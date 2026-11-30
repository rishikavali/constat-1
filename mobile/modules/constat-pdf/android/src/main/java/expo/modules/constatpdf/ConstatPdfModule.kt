package expo.modules.constatpdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.math.roundToInt

class ConstatPdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ConstatPdf")

    AsyncFunction("validate") { source: String ->
      readPdf(source) { require(it.pageCount > 0) }
    }

    AsyncFunction("renderPage") { source: String, destination: String, index: Int ->
      readPdf(source) { pdf ->
        pdf.openPage(index).use { page ->
          val scale = 2400.0 / maxOf(page.width, page.height)
          val width = (page.width * scale).roundToInt().coerceAtLeast(1)
          val height = (page.height * scale).roundToInt().coerceAtLeast(1)
          val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
          try {
            image.eraseColor(Color.WHITE)
            val transform = Matrix().apply { setScale(width.toFloat() / page.width, height.toFloat() / page.height) }
            page.render(image, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            cacheFile(destination).outputStream().use { require(image.compress(Bitmap.CompressFormat.PNG, 100, it)) }
          } finally {
            image.recycle()
          }
        }
        pdf.pageCount
      }
    }
  }

  private fun <T> readPdf(uri: String, read: (PdfRenderer) -> T): T =
    ParcelFileDescriptor.open(cacheFile(uri), ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use(read)
    }

  private fun cacheFile(value: String): File {
    val uri = Uri.parse(value)
    require(uri.scheme == "file")
    val file = File(requireNotNull(uri.path)).canonicalFile
    val cache = requireNotNull(appContext.reactContext).cacheDir.canonicalPath
    require(file.path.startsWith(cache + File.separator))
    return file
  }
}
