import Foundation
import Vision
import AppKit

let args = CommandLine.arguments.dropFirst()
var detected: [String] = []
var seen = Set<String>()

let pattern = #"(?:OBJ\d{1,3}-[A-Z0-9]{3,10}|[A-Z]{2,5}\d{0,3}-[A-Z0-9]{3,10})"#
let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])

let bannedPrefix: Set<String> = ["HTTP", "HTTPS", "KRW", "USD", "WIDTH", "WEIGHT", "UP", "OFF", "SALE", "STEP"]

for path in args {
    let url = URL(fileURLWithPath: path)
    guard let img = NSImage(contentsOf: url),
          let tiff = img.tiffRepresentation,
          let bitmap = NSBitmapImageRep(data: tiff),
          let cgImg = bitmap.cgImage else { continue }

    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    req.recognitionLanguages = ["en-US"]

    let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
    try? handler.perform([req])

    guard let results = req.results else { continue }
    for obs in results {
        guard let top = obs.topCandidates(1).first?.string else { continue }
        let normalized = top
            .replacingOccurrences(of: "—", with: "-")
            .replacingOccurrences(of: "–", with: "-")
            .replacingOccurrences(of: "_", with: "-")
            .uppercased()

        let nsStr = normalized as NSString
        let matches = regex?.matches(in: normalized, options: [], range: NSRange(location: 0, length: nsStr.length)) ?? []
        for m in matches {
            let token = nsStr.substring(with: m.range)
            let parts = token.split(separator: "-")
            guard parts.count >= 2 else { continue }
            let pfx = String(parts[0]).replacingOccurrences(of: "\\d+$", with: "", options: .regularExpression)
            if bannedPrefix.contains(pfx) { continue }
            let hasLetter = token.rangeOfCharacter(from: .letters) != nil
            let hasDigit = token.rangeOfCharacter(from: .decimalDigits) != nil
            if hasLetter && hasDigit && token.count >= 5 && token.count <= 20 && !seen.contains(token) {
                seen.insert(token)
                detected.append(token)
            }
        }
    }
}

print(detected.prefix(6).joined(separator: ","))
