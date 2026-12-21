import AppKit

let dir = URL(fileURLWithPath:"build/AppIcon.iconset")
try FileManager.default.createDirectory(at:dir, withIntermediateDirectories:true)
for base in [16,32,128,256,512] {
    for scale in [1,2] {
        let pixels = base*scale
        let rep = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:pixels,pixelsHigh:pixels,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:rep)
        let k=CGFloat(pixels)/48
        NSGraphicsContext.current!.cgContext.scaleBy(x:k,y:k)
        NSColor(srgbRed:0.2,green:0.2,blue:0.27,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:4,y:4,width:40,height:40),xRadius:10,yRadius:10).fill()
        NSColor(srgbRed:1,green:0.72,blue:0.46,alpha:1).setFill()
        let sun=NSBezierPath()
        sun.appendArc(withCenter:NSPoint(x:24,y:20),radius:10,startAngle:0,endAngle:180)
        sun.fill()
        NSColor.white.setStroke()
        for (x,y,u,v) in [(11,19,37,19),(16,15,32,15),(24,36,24,33),(13,31,15,29),(35,31,33,29)] {
            let line=NSBezierPath()
            line.lineCapStyle = .round
            line.lineWidth=2
            line.move(to:NSPoint(x:x,y:y))
            line.line(to:NSPoint(x:u,y:v))
            line.stroke()
        }
        NSGraphicsContext.restoreGraphicsState()
        let name="icon_\(base)x\(base)"+(scale==2 ? "@2x" : "")+".png"
        try rep.representation(using:.png,properties:[:])!.write(to:dir.appendingPathComponent(name))
    }
}
