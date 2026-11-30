import ExpoModulesCore
import UIKit

private struct InvalidDocument: Error {}

public final class ConstatPdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ConstatPdf")

    AsyncFunction("validate") { (source: String) in
      _ = try self.open(source)
    }

    AsyncFunction("renderPage") { (source: String, destination: String, index: Int) -> Int in
      let document = try self.open(source)
      guard index >= 0, index < document.numberOfPages, let page = document.page(at: index + 1) else {
        throw InvalidDocument()
      }
      let bounds = page.getBoxRect(.cropBox)
      let rotated = page.rotationAngle % 180 != 0
      let width = rotated ? bounds.height : bounds.width
      let height = rotated ? bounds.width : bounds.height
      guard width.isFinite, height.isFinite, width > 0, height > 0 else { throw InvalidDocument() }

      let scale = 2400 / max(width, height)
      let size = CGSize(width: max(1, (width * scale).rounded()), height: max(1, (height * scale).rounded()))
      let rect = CGRect(origin: .zero, size: size)
      let pageRect = CGRect(x: 0, y: 0, width: width, height: height)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let png = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
        let cg = context.cgContext
        cg.setFillColor(UIColor.white.cgColor)
        cg.fill(rect)
        cg.translateBy(x: 0, y: size.height)
        cg.scaleBy(x: 1, y: -1)
        // The drawing transform positions the original page. Scale its points to output pixels explicitly.
        cg.scaleBy(x: size.width / width, y: size.height / height)
        cg.concatenate(page.getDrawingTransform(.cropBox, rect: pageRect, rotate: 0, preserveAspectRatio: true))
        cg.drawPDFPage(page)
      }
      try png.write(to: self.cacheFile(destination), options: .atomic)
      return document.numberOfPages
    }
  }

  private func open(_ uri: String) throws -> CGPDFDocument {
    let location = try cacheFile(uri)
    guard let document = CGPDFDocument(location as CFURL), document.isUnlocked, document.numberOfPages > 0 else {
      throw InvalidDocument()
    }
    return document
  }

  private func cacheFile(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL,
      let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
      throw InvalidDocument()
    }
    let file = url.standardizedFileURL.resolvingSymlinksInPath()
    guard file.path.hasPrefix(cache.resolvingSymlinksInPath().path + "/") else { throw InvalidDocument() }
    return file
  }
}
