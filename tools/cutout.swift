import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

// usage: cutout <in> <out.png>   -> subject on a plain white background (flattened), saved as PNG
let args = CommandLine.arguments
guard args.count == 3, let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { FileHandle.standardError.write(Data("cannot read input\n".utf8)); exit(2) }
let req = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
do { try handler.perform([req]) } catch { FileHandle.standardError.write(Data("vision failed: \(error)\n".utf8)); exit(3) }
guard let obs = req.results?.first, !obs.allInstances.isEmpty else { FileHandle.standardError.write(Data("no subject\n".utf8)); exit(4) }
guard let buf = try? obs.generateMaskedImage(ofInstances: obs.allInstances, from: handler, croppedToInstancesExtent: true) else { exit(5) }
let ci = CIImage(cvPixelBuffer: buf)
let white = CIImage(color: CIColor(red: 1, green: 1, blue: 1)).cropped(to: ci.extent)
let flat = ci.composited(over: white)
let ctx = CIContext()
guard let out = ctx.createCGImage(flat, from: flat.extent),
      let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL, UTType.png.identifier as CFString, 1, nil) else { exit(6) }
CGImageDestinationAddImage(dest, out, nil)
exit(CGImageDestinationFinalize(dest) ? 0 : 7)
