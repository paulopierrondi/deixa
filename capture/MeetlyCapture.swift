// MeetlyCapture — captura áudio do sistema (a outra ponta da chamada) e do
// microfone (Paulo) via ScreenCaptureKit, converte para PCM 16 kHz mono e
// escreve em stdout com framing binário que marca a origem de cada bloco.
//
// Framing (little-endian):
//   'M' 'T' 'L' 'Y' | uint8 source (0 = system, 1 = mic) | uint32 length | payload int16
//   'M' 'T' 'L' 'T' | uint8 source | uint32 length | payload JSON utf-8 (rascunho, so com --drafts)
//
// --drafts <locale> (macOS 26+): roda o reconhecedor nativo da Apple (SpeechAnalyzer,
// no aparelho) sobre o mesmo PCM de cada canal e manda o texto com o tempo de cada
// pedaco, em segundos desde a primeira amostra daquele canal. Sem suporte, segue so com PCM.
//
// Requer permissão de Gravação de Tela (ScreenCaptureKit) e de Microfone.
// O macOS pede as duas na primeira execução.

import AVFoundation
import CoreMedia
import Foundation
import ScreenCaptureKit
import Speech

let targetSampleRate = 16_000.0
let captureSampleRate = 48_000

enum Source: UInt8 {
    case system = 0
    case mic = 1
}

/// Serializa a escrita em stdout: as duas fontes chegam em filas distintas.
final class FrameWriter {
    private let queue = DispatchQueue(label: "meetly.capture.stdout")
    private let handle = FileHandle.standardOutput

    func write(source: Source, samples: [Int16]) {
        guard !samples.isEmpty else { return }
        var frame = Data(capacity: samples.count * 2 + 9)
        frame.append(contentsOf: [0x4D, 0x54, 0x4C, 0x59]) // "MTLY"
        frame.append(source.rawValue)
        var byteCount = UInt32(samples.count * 2).littleEndian
        withUnsafeBytes(of: &byteCount) { frame.append(contentsOf: $0) }
        samples.withUnsafeBufferPointer { buffer in
            frame.append(UnsafeRawBufferPointer(buffer).bindMemory(to: UInt8.self))
        }
        send(frame)
    }

    func writeText(source: Source, json: Data) {
        guard !json.isEmpty, json.count <= 65_536 else { return }
        var frame = Data(capacity: json.count + 9)
        frame.append(contentsOf: [0x4D, 0x54, 0x4C, 0x54]) // "MTLT"
        frame.append(source.rawValue)
        var byteCount = UInt32(json.count).littleEndian
        withUnsafeBytes(of: &byteCount) { frame.append(contentsOf: $0) }
        frame.append(json)
        send(frame)
    }

    private func send(_ frame: Data) {
        queue.async { [handle] in
            do {
                try handle.write(contentsOf: frame)
            } catch {
                // stdout fechou (servidor caiu): encerra em vez de vazar CPU.
                exit(0)
            }
        }
    }
}

/// Downmix para mono + resample por média de blocos (decimação com box filter,
/// suficiente para fala em 16 kHz e barato o bastante para tempo real).
final class MonoResampler {
    private let ratio: Double
    private var accumulator = 0.0
    private var accumulated = 0.0

    init(inputSampleRate: Double) {
        ratio = max(1.0, inputSampleRate / targetSampleRate)
    }

    func process(_ frames: [Float]) -> [Int16] {
        var out: [Int16] = []
        out.reserveCapacity(Int(Double(frames.count) / ratio) + 2)
        for sample in frames {
            accumulator += Double(sample)
            accumulated += 1
            if accumulated >= ratio {
                let mean = accumulator / accumulated
                let clamped = max(-1.0, min(1.0, mean))
                out.append(Int16(clamped * 32767.0))
                accumulator = 0
                accumulated = 0
            }
        }
        return out
    }
}

final class AudioTap: NSObject, SCStreamOutput, SCStreamDelegate {
    private let writer: FrameWriter
    private var drafts: [Source: DraftFeed] = [:]
    private var resamplers: [Source: MonoResampler] = [:]
    /// Amostras ja escritas por canal: o tempo do rascunho conta nesta escala (a mesma do servidor).
    private var written: [Source: Int64] = [:]
    private let lock = NSLock()

    init(writer: FrameWriter) {
        self.writer = writer
    }

    /// O rascunho pode ligar depois que a captura ja comecou: o tempo segue pela contagem de amostras.
    func attach(_ draft: DraftFeed, to source: Source) {
        lock.lock(); drafts[source] = draft; lock.unlock()
    }

    /// Escreve o PCM e alimenta o rascunho com as mesmas amostras e a posicao absoluta delas.
    func emit(source: Source, samples: [Int16]) {
        guard !samples.isEmpty else { return }
        lock.lock()
        let start = written[source] ?? 0
        written[source] = start + Int64(samples.count)
        let draft = drafts[source]
        lock.unlock()
        writer.write(source: source, samples: samples)
        draft?.feed(samples, startSample: start)
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        let source: Source
        switch type {
        case .audio: source = .system
        case .microphone: source = .mic
        default: return
        }
        guard sampleBuffer.isValid, CMSampleBufferGetNumSamples(sampleBuffer) > 0 else { return }
        guard let formatDescription = CMSampleBufferGetFormatDescription(sampleBuffer),
              let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(formatDescription)?.pointee
        else { return }

        var mono: [Float] = []
        do {
            try sampleBuffer.withAudioBufferList { audioBufferList, _ in
                let buffers = Array(audioBufferList)
                guard let first = buffers.first, let firstData = first.mData else { return }
                let frameCount = Int(first.mDataByteSize) / MemoryLayout<Float>.size
                guard frameCount > 0 else { return }
                mono = Array(UnsafeBufferPointer(start: firstData.assumingMemoryBound(to: Float.self), count: frameCount))
                // Canais adicionais chegam em buffers separados (não-interleaved).
                for extra in buffers.dropFirst() {
                    guard let data = extra.mData else { continue }
                    let pointer = UnsafeBufferPointer(
                        start: data.assumingMemoryBound(to: Float.self),
                        count: min(frameCount, Int(extra.mDataByteSize) / MemoryLayout<Float>.size)
                    )
                    for index in 0..<pointer.count { mono[index] += pointer[index] }
                }
                if buffers.count > 1 {
                    let divisor = Float(buffers.count)
                    for index in 0..<mono.count { mono[index] /= divisor }
                }
            }
        } catch {
            return
        }
        guard !mono.isEmpty else { return }

        lock.lock()
        let resampler = resamplers[source] ?? MonoResampler(inputSampleRate: asbd.mSampleRate)
        resamplers[source] = resampler
        let converted = resampler.process(mono)
        lock.unlock()

        emit(source: source, samples: converted)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        FileHandle.standardError.write(Data("[meetly-capture] stream parou: \(error.localizedDescription)\n".utf8))
        exit(3)
    }
}

func fail(_ message: String, code: Int32) -> Never {
    FileHandle.standardError.write(Data("[meetly-capture] \(message)\n".utf8))
    exit(code)
}

func note(_ message: String) {
    FileHandle.standardError.write(Data("[meetly-capture] \(message)\n".utf8))
}

/// Entrada do rascunho de um canal; a implementacao real so existe no macOS 26+.
protocol DraftFeed: AnyObject {
    func feed(_ samples: [Int16], startSample: Int64)
}

// SpeechAnalyzer so existe no SDK do macOS 26 (Swift 6.2+); toolchain antigo compila o helper sem rascunho.
#if compiler(>=6.2)
@available(macOS 26.0, *)
final class NativeDraft: DraftFeed {
    private let source: Source
    private let writer: FrameWriter
    private let transcriber: SpeechTranscriber
    private let analyzer: SpeechAnalyzer
    private let input = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: targetSampleRate, channels: 1, interleaved: false)!
    private var format: AVAudioFormat
    private var converter: AVAudioConverter?
    private let stream: AsyncStream<AnalyzerInput>
    private let continuation: AsyncStream<AnalyzerInput>.Continuation

    private init(source: Source, writer: FrameWriter, locale: Locale) {
        self.source = source
        self.writer = writer
        transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [],
                                        reportingOptions: [.volatileResults, .fastResults], attributeOptions: [.audioTimeRange])
        analyzer = SpeechAnalyzer(modules: [transcriber])
        format = input
        (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream(bufferingPolicy: .bufferingNewest(1024))
    }

    /// Nil quando o idioma nao e suportado ou o modelo ainda nao esta no aparelho (pede a instalacao para a proxima).
    static func start(source: Source, writer: FrameWriter, localeId: String) async -> NativeDraft? {
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: localeId)) else {
            note("rascunho indisponivel: idioma \(localeId) sem suporte"); return nil
        }
        let installed = await SpeechTranscriber.installedLocales.contains { $0.identifier(.bcp47) == locale.identifier(.bcp47) }
        let draft = NativeDraft(source: source, writer: writer, locale: locale)
        guard installed else {
            note("rascunho indisponivel: modelo \(locale.identifier(.bcp47)) nao instalado; pedindo ao macOS")
            if let request = try? await AssetInventory.assetInstallationRequest(supporting: [draft.transcriber]) {
                Task.detached { try? await request.downloadAndInstall() }
            }
            return nil
        }
        do {
            if let best = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [draft.transcriber]), best != draft.input {
                draft.format = best
                draft.converter = AVAudioConverter(from: draft.input, to: best)
            }
            try await draft.analyzer.prepareToAnalyze(in: draft.format)
            try await draft.analyzer.start(inputSequence: draft.stream)
        } catch {
            note("rascunho indisponivel: \(error.localizedDescription)"); return nil
        }
        draft.listen()
        writer.writeText(source: source, json: Data("{\"ready\":true}".utf8))
        return draft
    }

    private func listen() {
        let transcriber = transcriber, writer = writer, source = source
        Task.detached(priority: .userInitiated) {
            do {
                for try await result in transcriber.results {
                    var runs: [[Any]] = []
                    for run in result.text.runs {
                        guard let range = run.audioTimeRange else { continue }
                        let start = range.start.seconds, end = range.end.seconds
                        guard start.isFinite, end.isFinite else { continue }
                        runs.append([String(result.text[run.range].characters), start, end])
                    }
                    let payload: [String: Any] = ["final": result.isFinal, "runs": runs]
                    if let json = try? JSONSerialization.data(withJSONObject: payload) { writer.writeText(source: source, json: json) }
                }
            } catch {
                note("rascunho parou: \(error.localizedDescription)")
            }
        }
    }

    /// `startSample`: posicao absoluta da primeira amostra; buffer descartado na fila nao desalinha o tempo.
    func feed(_ samples: [Int16], startSample: Int64) {
        let at = CMTime(value: startSample, timescale: CMTimeScale(targetSampleRate))
        guard !samples.isEmpty,
              let buffer = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(samples.count)) else { return }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { buffer.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        guard let converter else { continuation.yield(AnalyzerInput(buffer: buffer, bufferStartTime: at)); return }
        let capacity = AVAudioFrameCount(Double(samples.count) * format.sampleRate / targetSampleRate) + 32
        guard let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return }
        var used = false
        _ = converter.convert(to: converted, error: nil) { _, status in
            if used { status.pointee = .noDataNow; return nil }
            used = true; status.pointee = .haveData; return buffer
        }
        continuation.yield(AnalyzerInput(buffer: converted, bufferStartTime: at))
    }
}
#endif

@main
struct MeetlyCapture {
    private static func attachDrafts(locale draftLocale: String?, sources: [Source], writer: FrameWriter, tap: AudioTap) async {
        guard let draftLocale else { return }
        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            await withTaskGroup(of: (Source, DraftFeed?).self) { group in
                for source in sources {
                    group.addTask { (source, await NativeDraft.start(source: source, writer: writer, localeId: draftLocale)) }
                }
                for await (source, draft) in group {
                    if let draft { tap.attach(draft, to: source) }
                }
            }
        } else {
            note("rascunho indisponivel: requer macOS 26")
        }
        #else
        note("rascunho indisponivel: helper compilado sem o SDK do macOS 26 (\(draftLocale))")
        #endif
    }

    private static func runWavReplay(path wavPath: String, draftLocale: String?, writer: FrameWriter, tap: AudioTap) async -> Never {
        await attachDrafts(locale: draftLocale, sources: [.system], writer: writer, tap: tap)
        guard let data = FileManager.default.contents(atPath: wavPath), data.count > 44 else { fail("wav ilegivel", code: 2) }
        let samples = data.subdata(in: 44..<(data.count - (data.count - 44) % 2)).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
        let started = ContinuousClock.now
        var offset = 0
        while offset < samples.count {
            let chunk = Array(samples[offset..<min(offset + 1_600, samples.count)])
            tap.emit(source: .system, samples: chunk)
            offset += chunk.count
            try? await Task.sleep(until: started + .milliseconds(offset * 1000 / 16_000), clock: .continuous)
        }
        try? await Task.sleep(for: .seconds(2))
        exit(0)
    }

    private static func requestMicIfNeeded(_ wantsMic: Bool) async {
        // O pedido implicito do ScreenCaptureKit nao re-prompta quando existe
        // decisao TCC negada ou orfa; o pedido formal cria a entrada correta
        // keyed a assinatura deste binario.
        guard wantsMic else { return }
        let granted = await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
        }
        guard granted else {
            fail("sem permissão de Microfone — libere em Ajustes > Privacidade e Segurança > Microfone", code: 7)
        }
    }

    private static func startLiveStream(wantsSystem: Bool, wantsMic: Bool, tap: AudioTap) async -> SCStream {
        let content: SCShareableContent
        do {
            content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        } catch {
            fail("sem permissão de Gravação de Tela — libere em Ajustes > Privacidade e Segurança > Gravação de Tela (\(error.localizedDescription))", code: 4)
        }
        guard let display = content.displays.first else { fail("nenhum display disponível", code: 5) }

        let configuration = SCStreamConfiguration()
        configuration.capturesAudio = wantsSystem
        configuration.sampleRate = captureSampleRate
        configuration.channelCount = 2
        configuration.excludesCurrentProcessAudio = true
        configuration.captureMicrophone = wantsMic
        // O vídeo é obrigatório no SCStream; mantemos o mínimo possível.
        configuration.width = 2
        configuration.height = 2
        configuration.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        configuration.queueDepth = 6

        let filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
        let stream = SCStream(filter: filter, configuration: configuration, delegate: tap)
        let queue = DispatchQueue(label: "meetly.capture.samples", qos: .userInitiated)
        do {
            if wantsSystem { try stream.addStreamOutput(tap, type: .audio, sampleHandlerQueue: queue) }
            if wantsMic { try stream.addStreamOutput(tap, type: .microphone, sampleHandlerQueue: queue) }
            try await stream.startCapture()
        } catch {
            fail("falha ao iniciar captura: \(error.localizedDescription)", code: 6)
        }
        return stream
    }

    static func main() async {
        let argv = Array(CommandLine.arguments.dropFirst())
        let arguments = Set(argv)
        let wantsSystem = !arguments.contains("--no-system")
        let wantsMic = !arguments.contains("--no-mic")
        guard wantsSystem || wantsMic else { fail("nada para capturar", code: 2) }
        let draftLocale = argv.firstIndex(of: "--drafts").flatMap { argv.indices.contains($0 + 1) ? argv[$0 + 1] : nil }
        let wavPath = argv.firstIndex(of: "--wav").flatMap { argv.indices.contains($0 + 1) ? argv[$0 + 1] : nil }

        let writer = FrameWriter()
        let tap = AudioTap(writer: writer)

        // Prova sem permissao de tela/microfone: um WAV 16 kHz mono entra como "sistema", em tempo real,
        // pelo mesmo caminho de PCM e rascunho. Uso: meetly-capture --wav <arquivo> [--drafts pt-BR]
        if let wavPath {
            await runWavReplay(path: wavPath, draftLocale: draftLocale, writer: writer, tap: tap)
        }

        await requestMicIfNeeded(wantsMic)
        let stream = await startLiveStream(wantsSystem: wantsSystem, wantsMic: wantsMic, tap: tap)

        FileHandle.standardError.write(Data("[meetly-capture] capturando (sistema=\(wantsSystem) microfone=\(wantsMic))\n".utf8))

        // Rascunho liga em paralelo depois do audio aberto: nenhuma palavra inicial se perde e o tempo segue pelas amostras.
        let draftSources = [wantsSystem ? Source.system : nil, wantsMic ? Source.mic : nil].compactMap { $0 }
        Task { await attachDrafts(locale: draftLocale, sources: draftSources, writer: writer, tap: tap) }

        let stop: @Sendable () -> Void = {
            Task { try? await stream.stopCapture(); exit(0) }
        }
        signal(SIGINT, SIG_IGN)
        signal(SIGTERM, SIG_IGN)
        let sigint = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
        let sigterm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        sigint.setEventHandler(handler: stop)
        sigterm.setEventHandler(handler: stop)
        sigint.resume()
        sigterm.resume()

        while true { try? await Task.sleep(nanoseconds: 1_000_000_000) }
    }
}
