// Capture d'écran d'un widget, préparée dans le navigateur : l'image est redessinée (ce qui retire aussi
// ses métadonnées), réduite à 1200 px de large au plus, puis compressée jusqu'à tenir dans la limite du
// serveur. Null si le fichier n'est pas une image lisible.

const MAX_WIDTH = 1200;
// 300 Ko en octets, donc un tiers de plus en base64 (MAX_WIDGET_SCREENSHOT_BYTES, library-commands.ts).
const MAX_DATA_URL_LENGTH = 400_000;

export async function screenshotFrom(file: Blob): Promise<string | null> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    return null;
  }
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  for (const [width, quality] of [[MAX_WIDTH, 0.85], [MAX_WIDTH, 0.6], [800, 0.6], [480, 0.5]]) {
    const scale = Math.min(1, width / image.width);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    // Fond blanc : le JPEG n'a pas de transparence.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.startsWith("data:image/jpeg;base64,") && url.length <= MAX_DATA_URL_LENGTH) return url;
  }
  return null;
}
