import { MAX_PROFILE_PHOTO_LENGTH } from "@9thround/challenges";

const SIDE_PX = 320;
/** About 15 KB once encoded: sharp enough for a face on a phone or a list. */
const TARGET_LENGTH = 20_000;
const QUALITIES = [0.75, 0.6, 0.45, 0.3];

/**
 * Turns any picture into a small square, on the member's own phone: the
 * original (often several MB) is never uploaded. Redrawing it also drops
 * everything hidden in the file, such as where it was taken.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    // An <img> already applies the phone's rotation, so portraits stay upright.
    await picture.decode();

    const side = Math.min(picture.naturalWidth, picture.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(SIDE_PX, side);
    const context = canvas.getContext("2d");
    if (!context || side === 0) throw new Error("No canvas");
    context.imageSmoothingQuality = "high";
    // Transparent pictures would otherwise turn black as a JPEG.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      picture,
      (picture.naturalWidth - side) / 2,
      // Faces sit above the middle of a portrait picture.
      (picture.naturalHeight - side) / 3,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    // iPhones cannot write WebP and quietly return a PNG instead: use JPEG there.
    const type = canvas.toDataURL("image/webp").startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
    let image = "";
    for (const quality of QUALITIES) {
      image = canvas.toDataURL(type, quality);
      if (image.length <= TARGET_LENGTH) return image;
    }
    if (image.length > MAX_PROFILE_PHOTO_LENGTH) throw new Error("Still too large");
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
