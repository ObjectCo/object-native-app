import Foundation
import Vision
import AppKit

let args = CommandLine.arguments.dropFirst()
var codes: [String] = []
var seenCodes = Set<String>()
var compParts: [String] = []
var widthVal = ""
var weightVal = ""

let codePattern = #"(?:OBJ\d{1,3}-[A-Z0-9]{3,10}|[A-Z]{2,5}\d{0,3}-[A-Z0-9]{3,10})"#
let codeRegex = try? NSRegularExpression(pattern: codePattern, options: [.caseInsensitive])
let fiberPattern = #"(?:Cotton|Polyester|Poly|Nylon|Rayon|Wool|Linen|Silk|Metal|Acrylic|Viscose|Tencel|Modal|Spandex|Elastane|PU|Cashmere|Alpaca|Hemp|Acetate|Cupro)\s*\d{1,3}\s*%"#
let fiberRegex = try? NSRegularExpression(pattern: fiberPattern, options: [.caseInsensitive])
let widthRegex = try? NSRegularExpression(pattern: #"(?:width\s*)?(\d{2,3}\s*(?:cm|in|\"))"#, options: [.caseInsensitive])
let weightRegex = try? NSRegularExpression(pattern: #"(?:weight\s*)?(\d{2,4}\s*(?:g/m2|gsm|m/g2|g/㎡|m/g²|g/yd))"#, options: [.caseInsensitive])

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
    var allLines: [String] = []
    for obs in results {
        if let s = obs.topCandidates(1).first?.string {
            allLines.append(s)
        }
    }
    let joined = allLines.joined(separator: " ")
        .replacingOccurrences(of: "—", with: "-")
        .replacingOccurrences(of: "–", with: "-")
        .replacingOccurrences(of: "_", with: "-")

    let upper = joined.uppercased()
    let nsUpper = upper as NSString
    for m in (codeRegex?.matches(in: upper, options: [], range: NSRange(location: 0, length: nsUpper.length)) ?? []) {
        let token = nsUpper.substring(with: m.range)
        let parts = token.split(separator: "-")
        guard parts.count >= 2 else { continue }
        let pfx = String(parts[0]).replacingOccurrences(of: "\\d+$", with: "", options: .regularExpression)
        if bannedPrefix.contains(pfx) { continue }
        if token.rangeOfCharacter(from: .letters) != nil && token.rangeOfCharacter(from: .decimalDigits) != nil {
            if !seenCodes.contains(token) {
                seenCodes.insert(token)
                codes.append(token)
            }
        }
    }

    let nsOrig = joined as NSString
    if compParts.isEmpty {
        for fm in (fiberRegex?.matches(in: joined, options: [], range: NSRange(location: 0, length: nsOrig.length)) ?? []) {
            let piece = nsOrig.substring(with: fm.range).replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            if !compParts.contains(piece) { compParts.append(piece) }
        }
    }
    if widthVal.isEmpty, let wm = widthRegex?.firstMatch(in: joined, options: [], range: NSRange(location: 0, length: nsOrig.length)), wm.numberOfRanges > 1 {
        widthVal = nsOrig.substring(with: wm.range(at: 1)).replacingOccurrences(of: " ", with: "")
    }
    if weightVal.isEmpty, let gm = weightRegex?.firstMatch(in: joined, options: [], range: NSRange(location: 0, length: nsOrig.length)), gm.numberOfRanges > 1 {
        weightVal = nsOrig.substring(with: gm.range(at: 1)).replacingOccurrences(of: " ", with: "")
    }
}

let out: [String: Any] = [
    "codes": Array(codes.prefix(6)),
    "comp": compParts.joined(separator: ", "),
    "width": widthVal,
    "weight": weightVal
]
if let data = try? JSONSerialization.data(withJSONObject: out, options: []),
   let jsonStr = String(data: data, encoding: .utf8) {
    print(jsonStr)
}
