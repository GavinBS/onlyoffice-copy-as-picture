// macOS helper. Only reads PNG/TIFF. The plugin does not bundle this file.
import AppKit
import ImageIO

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

func pixels(_ data: Data) -> (Int, Int, Data) {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        fail("Cannot decode image")
    }
    let w = image.width, h = image.height
    guard w <= 16384, h <= 16384, w * h <= 32000000 else { fail("Image exceeds plugin limits") }
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    var buffer = Data(count: w * h * 4)
    buffer.withUnsafeMutableBytes { (ptr: UnsafeMutableRawBufferPointer) in
        guard let ctx = CGContext(data: ptr.baseAddress, width: w, height: h,
                                  bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
            fail("Cannot allocate image buffer")
        }
        // Compare encoded RGB samples. CEF may label the clipboard TIFF with
        // the display profile while leaving the source pixel values intact.
        guard let rgb = image.copy(colorSpace: space) else { fail("Expected an RGB image") }
        ctx.draw(rgb, in: CGRect(x: 0, y: 0, width: w, height: h))
    }
    return (w, h, buffer)
}

let args = CommandLine.arguments
guard (2...3).contains(args.count) else { fail("Usage: swift tests/check-clipboard.swift export.png [readback.tiff]") }
let original = pixels(try Data(contentsOf: URL(fileURLWithPath: args[1])))
let actual: (Int, Int, Data)
if args.count == 3 {
    actual = pixels(try Data(contentsOf: URL(fileURLWithPath: args[2])))
} else {
    let board = NSPasteboard.general
    guard let type = board.availableType(from: [.png, .tiff]),
          let data = board.data(forType: type) else { fail("No PNG or TIFF on the clipboard") }
    print(type.rawValue)
    actual = pixels(data)
}
guard original == actual else { fail("Dimensions or decoded pixels differ") }
print("Identical RGBA values (ignoring ICC profiles), \(actual.0) × \(actual.1)")
