import { maxReceiptBytes, parseReceipt } from "@/lib/trip-split/ledger";

type OCRWorker = {
  recognize(image: Blob): Promise<{ data: { text: string } }>;
  terminate(): Promise<void>;
};

type Tesseract = {
  createWorker(languages: string[], mode: number, options: {
    workerPath: string;
    corePath: string;
    langPath: string;
    workerBlobURL: boolean;
  }): Promise<OCRWorker>;
};

declare global {
  interface Window { Tesseract?: Tesseract }
}

const assets = "/trip-split/ocr";
let loading: Promise<Tesseract> | undefined;

function loadReader() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  loading ??= new Promise<Tesseract>((resolve, reject) => {
    const script = document.createElement("script");
    const failed = () => {
      script.remove();
      loading = undefined;
      reject(Error("The receipt reader could not start."));
    };
    script.src = assets + "/tesseract.min.js";
    script.onload = () => window.Tesseract ? resolve(window.Tesseract) : failed();
    script.onerror = failed;
    document.head.append(script);
  });
  return loading;
}

export async function readReceipt(file: Blob) {
  const reader = await loadReader();
  const worker = await reader.createWorker(["spa", "eng"], 1, {
    workerPath: assets + "/worker.min.js",
    corePath: assets + "/tesseract-core-lstm.wasm.js",
    langPath: assets,
    workerBlobURL: false,
  });
  try {
    const { data } = await worker.recognize(file);
    return parseReceipt(data.text);
  } finally {
    await worker.terminate();
  }
}

function jpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(Error("The photo could not be prepared.")),
    "image/jpeg", quality,
  ));
}

export async function preparePhoto(file: File) {
  if (file.size > 30_000_000) throw Error("Choose a receipt photo smaller than 30 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || !image.naturalWidth) throw Error();
    for (const edge of [1800, 1350, 1000]) {
      const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await jpeg(canvas, 0.80);
      if (blob.size <= maxReceiptBytes) return blob;
    }
    throw Error();
  } catch {
    throw Error("This photo could not be opened. Try taking it in the app or choosing a JPEG.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function photoData(photo: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("The photo could not be attached."));
    reader.readAsDataURL(photo);
  });
}
