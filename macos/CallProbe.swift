import AppKit
import CoreAudio
import Darwin
import Foundation

// Lista quais aplicativos estao com microfone ou som de saida ativos. Nao abre
// nem le audio: so consulta o estado que o Core Audio ja publica.
// Saida: [{"id":"us.zoom.xos","input":true,"output":true}, ...]

func property(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal,
                               mElement: kAudioObjectPropertyElementMain)
}

func number<T: FixedWidthInteger>(_ id: AudioObjectID, _ selector: AudioObjectPropertySelector, _ type: T.Type) -> T? {
    var address = property(selector)
    var value = T.zero
    var size = UInt32(MemoryLayout<T>.size)
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

func audioBundle(_ id: AudioObjectID) -> String? {
    var address = property(kAudioProcessPropertyBundleID)
    var value: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr,
          let text = value?.takeRetainedValue() as String?, !text.isEmpty else { return nil }
    return text
}

// O Safari toca e grava por um processo do WebKit fora do Safari.app; o macOS sabe quem e o responsavel.
typealias ResponsiblePid = @convention(c) (pid_t) -> pid_t
let responsiblePid: ResponsiblePid? = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid")
    .map { unsafeBitCast($0, to: ResponsiblePid.self) }

/// Aplicativo mais externo que contem o executavel (helpers vivem dentro do app principal).
func containingApp(_ pid: pid_t) -> String? {
    var buffer = [CChar](repeating: 0, count: 4096)
    guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return nil }
    let path = String(cString: buffer)
    guard let end = path.range(of: ".app/") else { return nil }
    return Bundle(path: String(path[..<end.lowerBound]) + ".app")?.bundleIdentifier
}

/// Processos que so tocam avisos (o Teams chamando, entrada e saida): saem com o proprio nome, nao com o do app.
/// Mesma lista de CHIMES em src/autopilot.js.
let chimes: Set<String> = ["com.microsoft.teams2.helper"]

func owner(_ id: AudioObjectID, _ pid: pid_t) -> String? {
    if let own = audioBundle(id)?.lowercased(), chimes.contains(own) { return own }
    if let app = containingApp(pid) { return app }
    if let parent = responsiblePid?(pid), parent > 0, parent != pid, let app = containingApp(parent) { return app }
    return audioBundle(id) ?? NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
}

var address = property(kAudioHardwarePropertyProcessObjectList)
var size: UInt32 = 0
let system = AudioObjectID(kAudioObjectSystemObject)
guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { exit(1) }
var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
if !ids.isEmpty {
    let status = ids.withUnsafeMutableBytes {
        AudioObjectGetPropertyData(system, &address, 0, nil, &size, $0.baseAddress!)
    }
    guard status == noErr else { exit(1) }
    ids = Array(ids.prefix(Int(size) / MemoryLayout<AudioObjectID>.size))
}

struct Activity: Encodable { let id: String; var input: Bool; var output: Bool }
var apps: [String: Activity] = [:]
for id in ids {
    // Processo que terminou no meio da leitura e pulado: um app que fecha nao derruba a deteccao dos outros.
    let input = (number(id, kAudioProcessPropertyIsRunningInput, UInt32.self) ?? 0) != 0
    let output = (number(id, kAudioProcessPropertyIsRunningOutput, UInt32.self) ?? 0) != 0
    guard input || output, let pid = number(id, kAudioProcessPropertyPID, pid_t.self),
          let name = owner(id, pid)?.lowercased() else { continue }
    var entry = apps[name] ?? Activity(id: name, input: false, output: false)
    entry.input = entry.input || input
    entry.output = entry.output || output
    apps[name] = entry
}
print(String(decoding: try JSONEncoder().encode(apps.values.sorted { $0.id < $1.id }), as: UTF8.self))
