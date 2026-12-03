// Check a fixed, non-identifying pattern before trusting canvas extraction.
// Privacy protection and broken canvas contexts can return noise or zeroes.
export function canReadCanvasPixels(): boolean {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return false;
    context.fillStyle = "#256db5";
    context.fillRect(0, 0, 16, 32);
    context.fillStyle = "#b56d25";
    context.fillRect(16, 0, 16, 32);
    const { data } = context.getImageData(0, 0, 32, 32);
    if (data.length !== 32 * 32 * 4) return false;
    for (let index = 0; index < data.length; index += 4) {
      const left = (index / 4) % 32 < 16;
      if (
        data[index] !== (left ? 37 : 181) ||
        data[index + 1] !== 109 ||
        data[index + 2] !== (left ? 181 : 37) ||
        data[index + 3] !== 255
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}
