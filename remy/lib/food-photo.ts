export type FoodPhoto = { mimeType: 'image/jpeg'; base64: string };

/** Canvas creates a new, bounded image; original metadata and bytes are not sent. */
export async function preparePhoto(file: File): Promise<FoodPhoto> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPEG, PNG, or WebP photo.");
  }
  if (file.size > 20_000_000) {
    throw new Error("Choose a photo smaller than 20 MB.");
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare this photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.84, 0.72, 0.6, 0.48]) {
      const encoded = canvas.toDataURL("image/jpeg", quality);
      const base64 = encoded.slice(encoded.indexOf(",") + 1);
      if (base64.length * 0.75 <= 900_000) return { mimeType: "image/jpeg", base64 };
    }
    throw new Error("This photo is still too large. Choose a smaller crop.");
  } finally {
    bitmap.close();
  }
}

