// nulls-helper — utilitário nativo do Nulls - Video Editor
//   nulls-helper text   < specs.json        → desenha títulos/legendas em PNG com alfa (CoreText)
//   nulls-helper track  <video> [amostras/s] → rostos + zona de interesse por instante (Vision), JSON no stdout
//   nulls-helper mask   <imagem> <saida.png> → máscara de pessoa (remoção de fundo, Vision)
//   nulls-helper trackobj <video> <t0> <t1> <x> <y> <w> <h> [amostras/s] → percurso de um objeto (Vision)
import Foundation
import AppKit
import CoreText
import AVFoundation
import Vision
#if canImport(ImagePlayground)
import ImagePlayground
#endif

func fail(_ msg: String) -> Never { FileHandle.standardError.write((msg + "\n").data(using: .utf8)!); exit(1) }

func color(_ hex: String?, _ fallback: NSColor) -> CGColor {
    guard var s = hex?.trimmingCharacters(in: .whitespaces), !s.isEmpty else { return fallback.cgColor }
    if s.hasPrefix("#") { s.removeFirst() }
    var v: UInt64 = 0; Scanner(string: s).scanHexInt64(&v)
    if s.count == 8 { return CGColor(srgbRed: CGFloat((v >> 24) & 255) / 255, green: CGFloat((v >> 16) & 255) / 255, blue: CGFloat((v >> 8) & 255) / 255, alpha: CGFloat(v & 255) / 255) }
    return CGColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
}

// ---------------- TEXT ----------------
struct TextSpec: Decodable {
    let out: String
    let text: String
    var font: String? = nil          // nome PostScript ou família
    var size: Double? = nil
    var weight: String? = nil        // regular | bold | black
    var color: String? = nil
    var highlight: [Int]? = nil      // índices de palavras destacadas
    var highlightColor: String? = nil
    var stroke: Double? = nil
    var strokeColor: String? = nil
    var shadow: Bool? = nil
    var box: Bool? = nil
    var boxColor: String? = nil
    var maxWidth: Double? = nil
    var align: String? = nil          // left | center | right
    var uppercase: Bool? = nil
    var canvasW: Int? = nil          // se definido, PNG tem este tamanho fixo
    var canvasH: Int? = nil
}

func makeFont(_ s: TextSpec) -> CTFont {
    let size = CGFloat(s.size ?? 64)
    var font: NSFont? = nil
    if let name = s.font, !name.isEmpty { font = NSFont(name: name, size: size) }
    if font == nil {
        let w: NSFont.Weight = s.weight == "black" ? .black : s.weight == "regular" ? .regular : s.weight == "medium" ? .medium : .bold
        font = NSFont.systemFont(ofSize: size, weight: w)
    } else if s.weight == "bold" || s.weight == "black" {
        font = NSFontManager.shared.convert(font!, toHaveTrait: .boldFontMask)
    }
    return font! as CTFont
}

func renderText(_ s0: TextSpec) {
    var s = s0
    let raw = (s.uppercase ?? false) ? s.text.uppercased() : s.text
    // nenhuma palavra pode ser partida: se a maior não couber na largura, reduz o tamanho da letra
    if let mw = s.maxWidth {
        let f0 = makeFont(s)
        let widest = raw.split(whereSeparator: { $0 == " " || $0 == "\n" }).map { w -> CGFloat in
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: String(w), attributes: [.font: f0]))
            return CTLineGetTypographicBounds(line, nil, nil, nil)
        }.max() ?? 0
        let room = CGFloat(mw) - CGFloat(s.stroke ?? 0) * 2 - 8
        if widest > room && widest > 0 { s.size = (s.size ?? 64) * Double(room / widest) * 0.97 }
    }
    let font = makeFont(s)
    let base = color(s.color, .white), hi = color(s.highlightColor, NSColor(srgbRed: 1, green: 0.8, blue: 0.2, alpha: 1))
    let para = NSMutableParagraphStyle()
    para.alignment = s.align == "left" ? .left : s.align == "right" ? .right : .center
    para.lineBreakMode = .byWordWrapping
    let attr = NSMutableAttributedString(string: raw, attributes: [
        .font: font, .foregroundColor: NSColor(cgColor: base)!, .paragraphStyle: para,
    ])
    if let hl = s.highlight, !hl.isEmpty {
        var idx = 0
        let ns = raw as NSString
        ns.enumerateSubstrings(in: NSRange(location: 0, length: ns.length), options: .byWords) { _, r, _, _ in
            if hl.contains(idx) { attr.addAttribute(.foregroundColor, value: NSColor(cgColor: hi)!, range: r) }
            idx += 1
        }
    }
    let size = CGFloat(s.size ?? 64)
    let pad = (s.box ?? false) ? size * 0.35 : size * 0.18 + CGFloat(s.stroke ?? 0)
    let maxW = CGFloat(s.maxWidth ?? 1600)
    let setter = CTFramesetterCreateWithAttributedString(attr)
    let fit = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(location: 0, length: 0), nil, CGSize(width: maxW, height: .greatestFiniteMagnitude), nil)
    let tw = ceil(fit.width), th = ceil(fit.height)
    let W = s.canvasW ?? Int(tw + pad * 2), H = s.canvasH ?? Int(th + pad * 2)
    guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("contexto") }
    let ox = (CGFloat(W) - tw) / 2, oy = (CGFloat(H) - th) / 2
    if s.box ?? false {
        let r = CGRect(x: ox - pad, y: oy - pad * 0.7, width: tw + pad * 2, height: th + pad * 1.4)
        ctx.setFillColor(color(s.boxColor, NSColor(white: 0, alpha: 0.6)))
        ctx.addPath(CGPath(roundedRect: r, cornerWidth: size * 0.22, cornerHeight: size * 0.22, transform: nil)); ctx.fillPath()
    }
    let path = CGPath(rect: CGRect(x: ox, y: oy, width: tw, height: th), transform: nil)
    let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), path, nil)
    if s.shadow ?? true { ctx.setShadow(offset: CGSize(width: 0, height: -size * 0.04), blur: size * 0.18, color: CGColor(gray: 0, alpha: 0.75)) }
    if let st = s.stroke, st > 0 {
        ctx.saveGState()
        ctx.setTextDrawingMode(.stroke); ctx.setLineWidth(CGFloat(st) * 2); ctx.setLineJoin(.round)
        let sc = color(s.strokeColor, .black)
        let strokeAttr = NSMutableAttributedString(attributedString: attr)
        strokeAttr.addAttribute(.foregroundColor, value: NSColor(cgColor: sc)!, range: NSRange(location: 0, length: strokeAttr.length))
        strokeAttr.addAttribute(.strokeColor, value: NSColor(cgColor: sc)!, range: NSRange(location: 0, length: strokeAttr.length))
        strokeAttr.addAttribute(.strokeWidth, value: CGFloat(st) * 100 / size * 2, range: NSRange(location: 0, length: strokeAttr.length))
        let fs2 = CTFramesetterCreateWithAttributedString(strokeAttr)
        CTFrameDraw(CTFramesetterCreateFrame(fs2, CFRange(location: 0, length: 0), path, nil), ctx)
        ctx.restoreGState()
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
    }
    CTFrameDraw(frame, ctx)
    guard let img = ctx.makeImage() else { fail("imagem") }
    let rep = NSBitmapImageRep(cgImage: img)
    guard let png = rep.representation(using: .png, properties: [:]) else { fail("png") }
    do { try png.write(to: URL(fileURLWithPath: s.out)) } catch { fail("escrever \(s.out): \(error)") }
    print("{\"out\":\"\(s.out)\",\"w\":\(W),\"h\":\(H)}")
}

// ---------------- TRACK (rostos + saliência) ----------------
func track(_ file: String, _ rate: Double) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: file))
    let sem = DispatchSemaphore(value: 0)
    var duration = 0.0
    Task { duration = (try? await asset.load(.duration).seconds) ?? 0; sem.signal() }
    sem.wait()
    if duration <= 0 { fail("vídeo inválido") }
    let gen = AVAssetImageGenerator(asset: asset)
    gen.appliesPreferredTrackTransform = true
    gen.maximumSize = CGSize(width: 640, height: 640)
    gen.requestedTimeToleranceBefore = CMTime(seconds: 0.2, preferredTimescale: 600)
    gen.requestedTimeToleranceAfter = CMTime(seconds: 0.2, preferredTimescale: 600)
    let step = 1.0 / max(rate, 0.1)
    var out: [[String: Any]] = []
    var t = 0.0
    while t < duration {
        var cg: CGImage? = nil
        let s2 = DispatchSemaphore(value: 0)
        gen.generateCGImageAsynchronously(for: CMTime(seconds: t, preferredTimescale: 600)) { img, _, _ in cg = img; s2.signal() }
        s2.wait()
        if let img = cg {
            let faceReq = VNDetectFaceRectanglesRequest()
            let salReq = VNGenerateAttentionBasedSaliencyImageRequest()
            let h = VNImageRequestHandler(cgImage: img, options: [:])
            try? h.perform([faceReq, salReq])
            // Vision usa origem em baixo-esquerda; convertemos para topo-esquerda (0..1)
            let faces: [[String: Double]] = (faceReq.results ?? []).map { f in
                let b = f.boundingBox
                return ["x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height, "c": Double(f.confidence)]
            }
            var sal: [String: Double]? = nil
            if let o = salReq.results?.first?.salientObjects?.max(by: { $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height }) {
                let b = o.boundingBox; sal = ["x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height]
            }
            var row: [String: Any] = ["t": (t * 1000).rounded() / 1000, "faces": faces]
            if let sal = sal { row["salient"] = sal }
            out.append(row)
        }
        t += step
    }
    let json = try! JSONSerialization.data(withJSONObject: ["duration": duration, "rate": rate, "samples": out])
    FileHandle.standardOutput.write(json)
}

// ---------------- TRACKOBJ (seguimento de um objeto escolhido, Vision) ----------------
// trackobj <video> <inicio> <fim> <x> <y> <w> <h> [amostras/s]  (caixa normalizada, origem no topo-esquerdo)
func trackObject(_ file: String, _ t0: Double, _ t1: Double, _ box: CGRect, _ rate: Double) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: file))
    let gen = AVAssetImageGenerator(asset: asset)
    gen.appliesPreferredTrackTransform = true
    gen.maximumSize = CGSize(width: 960, height: 960)
    gen.requestedTimeToleranceBefore = .zero
    gen.requestedTimeToleranceAfter = .zero
    // Vision usa origem em baixo-esquerda
    let obs0 = VNDetectedObjectObservation(boundingBox: CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height))
    let seq = VNSequenceRequestHandler()
    let req = VNTrackObjectRequest(detectedObjectObservation: obs0)
    req.trackingLevel = .accurate
    var out: [[String: Any]] = []
    var t = t0, lost = 0
    let step = 1.0 / max(rate, 1)
    while t <= t1 + 1e-6 {
        var cg: CGImage? = nil
        let s2 = DispatchSemaphore(value: 0)
        gen.generateCGImageAsynchronously(for: CMTime(seconds: t, preferredTimescale: 600)) { img, _, _ in cg = img; s2.signal() }
        s2.wait()
        guard let img = cg else { t += step; continue }
        do { try seq.perform([req], on: img) } catch { break }
        guard let r = req.results?.first as? VNDetectedObjectObservation else { break }
        if r.confidence < 0.25 { lost += 1; if lost > Int(rate) { break } } else { lost = 0 }
        req.inputObservation = r
        let b = r.boundingBox
        out.append(["t": (t * 1000).rounded() / 1000, "x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height, "c": Double(r.confidence)])
        if out.count % 10 == 0 { FileHandle.standardError.write("p \((t - t0) / max(0.001, t1 - t0))\n".data(using: .utf8)!) }
        t += step
    }
    let json = try! JSONSerialization.data(withJSONObject: ["samples": out])
    FileHandle.standardOutput.write(json)
}

// ---------------- MASK (pessoa) ----------------
func mask(_ input: String, _ output: String) {
    guard let src = NSImage(contentsOfFile: input), let cg = src.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fail("imagem inválida") }
    let req = VNGeneratePersonSegmentationRequest()
    req.qualityLevel = .accurate
    req.outputPixelFormat = kCVPixelFormatType_OneComponent8
    let h = VNImageRequestHandler(cgImage: cg, options: [:])
    do { try h.perform([req]) } catch { fail("segmentação: \(error)") }
    guard let buf = req.results?.first?.pixelBuffer else { fail("sem resultado") }
    let ci = CIImage(cvPixelBuffer: buf).transformed(by: CGAffineTransform(scaleX: CGFloat(cg.width) / CGFloat(CVPixelBufferGetWidth(buf)), y: CGFloat(cg.height) / CGFloat(CVPixelBufferGetHeight(buf))))
    let ctx = CIContext()
    guard let outCG = ctx.createCGImage(ci, from: CGRect(x: 0, y: 0, width: cg.width, height: cg.height)) else { fail("render") }
    let rep = NSBitmapImageRep(cgImage: outCG)
    try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: output))
    print("{\"out\":\"\(output)\"}")
}


// ---------------- SHAPE (máscara em tons de cinzento) ----------------
struct ShapeSpec: Decodable {
    let out: String
    let w: Int
    let h: Int
    let shape: String            // ellipse | rect | roundrect | path
    var x: Double? = nil; var y: Double? = nil; var rw: Double? = nil; var rh: Double? = nil
    var points: [[Double]]? = nil
    var feather: Double? = nil   // fração da menor dimensão
    var invert: Bool? = nil
}
func renderShape(_ s: ShapeSpec) {
    let W = s.w, H = s.h
    guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { fail("contexto") }
    let inv = s.invert ?? false
    ctx.setFillColor(gray: inv ? 1 : 0, alpha: 1); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
    ctx.setFillColor(gray: inv ? 0 : 1, alpha: 1)
    // coordenadas normalizadas com origem em cima-esquerda → CoreGraphics (origem em baixo)
    let fx = { (v: Double) in CGFloat(v) * CGFloat(W) }, fy = { (v: Double) in CGFloat(1 - v) * CGFloat(H) }
    let r = CGRect(x: fx(s.x ?? 0.25), y: fy((s.y ?? 0.25) + (s.rh ?? 0.5)), width: CGFloat(s.rw ?? 0.5) * CGFloat(W), height: CGFloat(s.rh ?? 0.5) * CGFloat(H))
    switch s.shape {
    case "ellipse": ctx.fillEllipse(in: r)
    case "rect": ctx.fill(r)
    case "roundrect": let rad = min(r.width, r.height) * 0.18; ctx.addPath(CGPath(roundedRect: r, cornerWidth: rad, cornerHeight: rad, transform: nil)); ctx.fillPath()
    case "path":
        guard let pts = s.points, pts.count >= 3 else { fail("pontos insuficientes") }
        ctx.move(to: CGPoint(x: fx(pts[0][0]), y: fy(pts[0][1])))
        for p in pts.dropFirst() { ctx.addLine(to: CGPoint(x: fx(p[0]), y: fy(p[1]))) }
        ctx.closePath(); ctx.fillPath()
    default: fail("forma desconhecida")
    }
    guard var img = ctx.makeImage() else { fail("imagem") }
    let f = s.feather ?? 0
    if f > 0 {
        let ci = CIImage(cgImage: img).clampedToExtent().applyingGaussianBlur(sigma: f * Double(min(W, H)))
        if let out = CIContext().createCGImage(ci, from: CGRect(x: 0, y: 0, width: W, height: H), format: .L8, colorSpace: CGColorSpaceCreateDeviceGray()) { img = out }
    }
    guard let png = NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:]) else { fail("png") }
    do { try png.write(to: URL(fileURLWithPath: s.out)) } catch { fail("escrever: \(error)") }
    print("{\"out\":\"\(s.out)\"}")
}

// ---------------- INPUT MONITOR (cliques e teclas, só leitura) ----------------
func keyLabel(_ e: CGEvent) -> String {
    let code = e.getIntegerValueField(.keyboardEventKeycode)
    let special: [Int64: String] = [36: "↩", 48: "⇥", 49: "Espaço", 51: "⌫", 53: "Esc", 117: "⌦", 123: "←", 124: "→", 125: "↓", 126: "↑", 116: "PgUp", 121: "PgDn", 115: "Home", 119: "End",
        122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6", 98: "F7", 100: "F8", 101: "F9", 109: "F10", 103: "F11", 111: "F12"]
    if let s = special[code] { return s }
    var len = 0; var chars = [UniChar](repeating: 0, count: 4)
    // sem modificadores, para obter a tecla base (ex.: "c" em ⌘C)
    let copy = e.copy()!; copy.flags = []
    copy.keyboardGetUnicodeString(maxStringLength: 4, actualStringLength: &len, unicodeString: &chars)
    return String(utf16CodeUnits: chars, count: len).uppercased()
}
func emit(_ obj: [String: Any]) {
    if let d = try? JSONSerialization.data(withJSONObject: obj) { FileHandle.standardOutput.write(d); FileHandle.standardOutput.write("\n".data(using: .utf8)!) }
}
func inputMonitor() {
    if !CGPreflightListenEventAccess() { _ = CGRequestListenEventAccess() }
    let mask: CGEventMask = (1 << CGEventType.leftMouseDown.rawValue) | (1 << CGEventType.rightMouseDown.rawValue) | (1 << CGEventType.keyDown.rawValue)
    let cb: CGEventTapCallBack = { _, type, event, _ in
        let t = Date().timeIntervalSince1970 * 1000
        if type == .leftMouseDown || type == .rightMouseDown {
            let p = event.location
            emit(["t": t, "type": "click", "x": p.x, "y": p.y, "button": type == .rightMouseDown ? "right" : "left"])
        } else if type == .keyDown {
            let f = event.flags; var mods = ""
            if f.contains(.maskControl) { mods += "⌃" }; if f.contains(.maskAlternate) { mods += "⌥" }; if f.contains(.maskShift) { mods += "⇧" }; if f.contains(.maskCommand) { mods += "⌘" }
            let shortcut = f.contains(.maskCommand) || f.contains(.maskControl) || f.contains(.maskAlternate)
            emit(["t": t, "type": "key", "key": keyLabel(event), "mods": mods, "shortcut": shortcut])
        } else if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput { /* reativado abaixo */ }
        return Unmanaged.passUnretained(event)
    }
    guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: cb, userInfo: nil) else {
        emit(["error": "permission"]); exit(2)
    }
    let src = CFMachPortCreateRunLoopSource(nil, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetCurrent(), src, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
    emit(["ready": true])
    // termina quando o processo pai fecha o stdin
    DispatchQueue.global().async { _ = FileHandle.standardInput.readDataToEndOfFile(); exit(0) }
    CFRunLoopRun()
}
// Limites (em pontos globais) de um ecrã ou janela do desktopCapturer: "screen:ID:0" / "window:ID:0"
func bounds(_ src: String) {
    let parts = src.split(separator: ":"); guard parts.count >= 2, let id = UInt32(parts[1]) else { fail("id inválido") }
    var r = CGRect.zero
    if parts[0] == "screen" { r = CGDisplayBounds(id) }
    else if let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, id) as? [[String: Any]], let b = info.first?[kCGWindowBounds as String] as? [String: Any] {
        r = CGRect(x: b["X"] as? Double ?? 0, y: b["Y"] as? Double ?? 0, width: b["Width"] as? Double ?? 0, height: b["Height"] as? Double ?? 0)
    }
    if r.width == 0 { r = CGDisplayBounds(CGMainDisplayID()) }
    emit(["x": r.minX, "y": r.minY, "w": r.width, "h": r.height])
}

// ---------------- IMAGEGEN (Apple Image Playground, no dispositivo) ----------------
func imageGen(_ prompt: String, _ out: String, _ styleName: String) {
    #if canImport(ImagePlayground)
    if #available(macOS 15.4, *) {
        let sem = DispatchSemaphore(value: 0); var ok = false; var msg = ""
        Task {
            do {
                let c = try await ImageCreator()
                let style = c.availableStyles.first(where: { $0.id.lowercased().contains(styleName.lowercased()) }) ?? c.availableStyles.first!
                for try await img in c.images(for: [.text(prompt)], style: style, limit: 1) {
                    try NSBitmapImageRep(cgImage: img.cgImage).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out)); ok = true
                }
            } catch { msg = "\(error)" }
            sem.signal()
        }
        sem.wait()
        if ok { print("{\"out\":\"\(out)\"}"); return }
        fail("imagegen: \(msg)")
    }
    #endif
    fail("imagegen: notSupported")
}

// Texto no ecrã (OCR, Apple Vision): uma imagem por linha no stdin → uma linha JSON por imagem
// {"file":…, "lines":[{"text":…, "conf":…, "box":[x,y,w,h]}]}  (caixa normalizada, origem em cima à esquerda)
func ocr(_ langs: [String]) {
    while let line = readLine() {
        let file = line.trimmingCharacters(in: .whitespaces)
        if file.isEmpty { continue }
        var out: [[String: Any]] = []
        if let img = NSImage(contentsOfFile: file), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) {
            let req = VNRecognizeTextRequest()
            req.recognitionLevel = .accurate
            req.usesLanguageCorrection = true
            if !langs.isEmpty { req.recognitionLanguages = langs }
            try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
            for o in req.results ?? [] {
                guard let c = o.topCandidates(1).first else { continue }
                let b = o.boundingBox
                out.append(["text": c.string, "conf": Double(c.confidence), "box": [b.minX, 1 - b.maxY, b.width, b.height]])
            }
        }
        emit(["file": file, "lines": out])
    }
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("uso: nulls-helper text|track|mask …") }
switch args[1] {
case "text":
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let specs = try? JSONDecoder().decode([TextSpec].self, from: data) else { fail("JSON inválido") }
    for s in specs { renderText(s) }
case "track":
    guard args.count >= 3 else { fail("uso: nulls-helper track <video> [amostras/s]") }
    track(args[2], args.count >= 4 ? Double(args[3]) ?? 2 : 2)
case "trackobj":
    guard args.count >= 9, let t0 = Double(args[3]), let t1 = Double(args[4]), let x = Double(args[5]), let y = Double(args[6]), let w = Double(args[7]), let h = Double(args[8]) else { fail("uso: nulls-helper trackobj <video> <t0> <t1> <x> <y> <w> <h> [amostras/s]") }
    trackObject(args[2], t0, t1, CGRect(x: x, y: y, width: w, height: h), args.count >= 10 ? Double(args[9]) ?? 10 : 10)
case "mask":
    guard args.count >= 4 else { fail("uso: nulls-helper mask <img> <out.png>") }
    mask(args[2], args[3])
case "shape":
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let specs = try? JSONDecoder().decode([ShapeSpec].self, from: data) else { fail("JSON inválido") }
    for s in specs { renderShape(s) }
case "input-monitor":
    inputMonitor()
case "bounds":
    guard args.count >= 3 else { fail("uso: nulls-helper bounds <screen:ID:0|window:ID:0>") }
    bounds(args[2])
case "imagegen":
    guard args.count >= 4 else { fail("uso: nulls-helper imagegen <texto> <saida.png> [estilo]") }
    imageGen(args[2], args[3], args.count >= 5 ? args[4] : "illustration")
case "ocr":
    ocr(args.count >= 3 ? args[2].split(separator: ",").map(String.init) : ["pt-PT", "en-US"])
case "version":
    print("nulls-helper 1.5")
default:
    fail("comando desconhecido: \(args[1])")
}
