self.onmessage = async ({data: bitmap}) => {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({type: "image/png"});
    self.postMessage({preview: new FileReaderSync().readAsDataURL(blob)});
  } catch (error) {
    self.postMessage({error: error.message || "Preview encoding failed"});
  } finally {
    bitmap.close();
  }
};
