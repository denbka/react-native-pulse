import AppKit

let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
for base in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let size = base * scale
        let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let context = NSGraphicsContext(bitmapImageRep: image)!.cgContext
        let factor = CGFloat(size) / 100
        context.scaleBy(x: factor, y: factor)
        context.setFillColor(red: 0.065, green: 0.078, blue: 0.10, alpha: 1)
        context.addPath(CGPath(roundedRect: CGRect(x: 6, y: 6, width: 88, height: 88),
                               cornerWidth: 22, cornerHeight: 22, transform: nil))
        context.fillPath()
        context.setStrokeColor(red: 0.38, green: 0.93, blue: 0.73, alpha: 1)
        context.setLineWidth(6)
        context.setLineJoin(.round)
        context.setLineCap(.round)
        context.addLines(between: [CGPoint(x: 18,y: 48), CGPoint(x: 31,y: 48), CGPoint(x: 43,y: 76),
                                   CGPoint(x: 56,y: 24), CGPoint(x: 69,y: 52), CGPoint(x: 82,y: 52)])
        context.strokePath()
        let suffix = scale == 1 ? "" : "@2x"
        try image.representation(using: .png, properties: [:])!.write(to:
            dir.appendingPathComponent("icon_\(base)x\(base)\(suffix).png"))
    }
}
