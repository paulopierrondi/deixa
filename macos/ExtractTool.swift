import Foundation
import ImageIO
import PDFKit
#if canImport(Translation) && compiler(>=6.2)
import Translation
#endif
import Vision

// Helper local offline da Deixa: extrai texto de prints (Apple Vision OCR), PDFs (PDFKit)
// e traduz localmente via Apple Neural Engine (TranslationSession, macOS 26+).
// Uso: meetly-extract ocr <arquivo> | meetly-extract pdf <arquivo> | meetly-extract translate <src> <tgt> <arquivo>
let maxChars = 40_000

func fail(_ message: String, code: String? = nil, status: Int32 = 1) -> Never {
    var payload: [String: Any] = ["ok": false, "error": message]
    if let code { payload["code"] = code }
    if let data = try? JSONSerialization.data(withJSONObject: payload),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    }
    fflush(stdout)
    exit(status)
}

func emit(_ text: String, pages: Int) -> Never {
    let clipped = String(text.prefix(maxChars))
    let payload: [String: Any] = ["ok": true, "text": clipped, "pages": pages]
    guard let data = try? JSONSerialization.data(withJSONObject: payload),
          let out = String(data: data, encoding: .utf8) else {
        fail("Falha ao serializar saída.")
    }
    print(out)
    fflush(stdout)
    exit(0)
}

func emitTranslation(_ text: String) -> Never {
    let clipped = String(text.prefix(maxChars))
    let payload: [String: Any] = ["ok": true, "text": clipped, "engine": "apple_neural"]
    guard let data = try? JSONSerialization.data(withJSONObject: payload),
          let out = String(data: data, encoding: .utf8) else {
        fail("Falha ao serializar tradução.")
    }
    print(out)
    fflush(stdout)
    exit(0)
}

func mapLang(_ code: String) -> String {
    switch code.lowercased() {
    case "pt", "pt-br": return "pt-BR"
    case "en", "en-us": return "en-US"
    case "es", "es-es": return "es-ES"
    default: return code
    }
}

func translateLocal(_ srcCode: String, _ tgtCode: String, _ path: String) -> Never {
    guard let raw = try? String(contentsOfFile: path, encoding: .utf8) else {
        fail("Arquivo de texto ilegível.")
    }
    let text = String(raw.trimmingCharacters(in: .whitespacesAndNewlines).prefix(8_000))
    if text.isEmpty { emitTranslation("") }

    #if canImport(Translation) && compiler(>=6.2)
    if #available(macOS 26.0, *) {
        let srcLang = Locale.Language(identifier: mapLang(srcCode))
        let tgtLang = Locale.Language(identifier: mapLang(tgtCode))
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) {
            fail("Tempo esgotado na tradução Apple.", code: "timeout", status: 1)
        }
        Task {
            do {
                let availability = LanguageAvailability()
                let status = await availability.status(from: srcLang, to: tgtLang)
                if status != .installed {
                    DispatchQueue.main.async { fail("Pacote de idioma Apple não instalado.", code: "not_installed", status: 2) }
                    return
                }
                let session = TranslationSession(installedSource: srcLang, target: tgtLang)
                let response = try await session.translate(text)
                let output = response.targetText
                DispatchQueue.main.async { emitTranslation(output) }
            } catch {
                let message = error.localizedDescription
                DispatchQueue.main.async { fail("Falha na tradução Apple: \(message)", code: "translate_error", status: 1) }
            }
        }
        dispatchMain()
    } else {
        fail("Apple Translation requer macOS 26+.", code: "unsupported_os", status: 2)
    }
    #else
    fail("Apple Translation requer SDK/macOS 26+.", code: "unsupported_os", status: 2)
    #endif
}

func extractPdf(_ path: String) {
    let url = URL(fileURLWithPath: path)
    guard let doc = PDFDocument(url: url) else { fail("PDF inválido ou ilegível.") }
    let count = min(doc.pageCount, 40)
    var parts: [String] = []
    for index in 0..<count {
        if let text = doc.page(at: index)?.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty {
            parts.append(text)
        }
    }
    emit(parts.joined(separator: "\n\n"), pages: doc.pageCount)
}

func extractOcr(_ path: String) {
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        fail("Imagem inválida ou não suportada.")
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["pt-BR", "en-US"]
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do {
        try handler.perform([request])
    } catch {
        fail("OCR indisponível: \(error.localizedDescription)")
    }
    let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    emit(lines.joined(separator: "\n"), pages: 1)
}

let args = CommandLine.arguments
if args.count == 5 && args[1] == "translate" {
    translateLocal(args[2], args[3], args[4])
}
guard args.count == 3 else { fail("Uso: meetly-extract <ocr|pdf> <arquivo> | meetly-extract translate <src> <tgt> <arquivo>") }
switch args[1] {
case "ocr": extractOcr(args[2])
case "pdf": extractPdf(args[2])
default: fail("Modo inválido.")
}
