const WATERMARK = "由 ResumeProof 生成";

function getExportElement(elementId: string): HTMLElement {
  const element = document.getElementById(elementId);
  if (!element) {
    throw new Error("未找到要导出的内容，请刷新页面后重试。");
  }
  return element;
}

function normalizeFileName(fileName: string): string {
  const cleaned = fileName.replace(/[\\/:*?"<>|]/g, "-").trim();
  return cleaned || "ResumeProof";
}

/** 把带透明通道的 canvas 压平到纯白背景，避免 PDF/图片出现黑底 */
function flattenToWhite(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const flattened = document.createElement("canvas");
  flattened.width = canvas.width;
  flattened.height = canvas.height;

  const ctx = flattened.getContext("2d");
  if (!ctx) return canvas;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, flattened.width, flattened.height);
  ctx.drawImage(canvas, 0, 0);
  return flattened;
}

/** 在 canvas 右下角绘制淡淡的水印 */
function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  const fontSize = Math.max(11, Math.round(width / 70));
  const padding = Math.max(12, Math.round(width * 0.018));

  ctx.save();
  ctx.font = `500 ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(WATERMARK, width - padding, height - padding);
  ctx.restore();
}

async function renderElement(elementId: string): Promise<HTMLCanvasElement> {
  const element = getExportElement(elementId);
  // Tailwind CSS v4 会输出 oklch/lab 颜色，原生 html2canvas 1.4 无法解析，
  // 这里使用 API 兼容、支持现代颜色函数的 html2canvas-pro。
  const html2canvas = (await import("html2canvas-pro")).default;

  const width = Math.max(element.scrollWidth, element.offsetWidth);
  const height = Math.max(element.scrollHeight, element.offsetHeight);

  const canvas = await html2canvas(element, {
    backgroundColor: "#ffffff",
    scale: 2,
    useCORS: true,
    allowTaint: false,
    imageTimeout: 15000,
    logging: false,
    width,
    height,
    windowWidth: Math.max(window.innerWidth, width),
    windowHeight: Math.max(window.innerHeight, height),
    onclone: (clonedDoc) => {
      const cloned = clonedDoc.getElementById(elementId);
      if (!cloned) return;

      // 强制浅色 + 纯白底色，避免系统深色模式或透明背景导致导出黑底
      cloned.style.backgroundColor = "#ffffff";
      cloned.style.colorScheme = "light";
      clonedDoc.documentElement.style.colorScheme = "light";
      clonedDoc.body.style.backgroundColor = "#ffffff";

      // 避免被外层滚动容器或 overflow:hidden 截断
      cloned.style.overflow = "visible";
      cloned.style.maxHeight = "none";
      let parent = cloned.parentElement;
      while (parent && parent !== clonedDoc.body) {
        parent.style.overflow = "visible";
        parent.style.maxHeight = "none";
        parent = parent.parentElement;
      }

      // 跨域图片加载失败时直接隐藏，避免整张截图失败
      cloned.querySelectorAll("img").forEach((img) => {
        img.crossOrigin = "anonymous";
        if (!img.complete || img.naturalWidth === 0) {
          img.style.display = "none";
        }
      });
    },
  });

  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error("导出内容为空，请稍后重试。");
  }

  return canvas;
}

export async function exportDOMToImage(
  elementId: string,
  fileName: string,
): Promise<void> {
  const canvas = flattenToWhite(await renderElement(elementId));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("图片生成失败，请稍后重试。");
  }
  drawWatermark(ctx, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (!blob) {
    throw new Error("图片生成失败，请稍后重试。");
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${normalizeFileName(fileName)}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function createPDFBlobFromDOM(
  elementId: string,
  options: { watermark?: boolean } = {},
): Promise<Blob> {
  const canvas = flattenToWhite(await renderElement(elementId));
  const { jsPDF } = await import("jspdf");

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const usableWidth = pageWidth - margin * 2;
  const usableHeight = pageHeight - margin * 2;
  const sliceHeight = Math.max(
    1,
    Math.floor((canvas.width * usableHeight) / usableWidth),
  );

  let offset = 0;
  let pageIndex = 0;

  while (offset < canvas.height) {
    const currentHeight = Math.min(sliceHeight, canvas.height - offset);
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = canvas.width;
    pageCanvas.height = currentHeight;

    const ctx = pageCanvas.getContext("2d");
    if (!ctx) {
      throw new Error("PDF 生成失败，请稍后重试。");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      offset,
      canvas.width,
      currentHeight,
      0,
      0,
      canvas.width,
      currentHeight,
    );
    if (options.watermark !== false) {
      drawWatermark(ctx, pageCanvas.width, pageCanvas.height);
    }

    if (pageIndex > 0) {
      pdf.addPage();
    }

    // 每一页先铺一层纯白底，避免 PDF 查看器显示黑底
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");

    const renderedHeight = (currentHeight * usableWidth) / canvas.width;
    pdf.addImage(
      pageCanvas.toDataURL("image/jpeg", 0.95),
      "JPEG",
      margin,
      margin,
      usableWidth,
      renderedHeight,
    );

    offset += currentHeight;
    pageIndex += 1;
  }

  return pdf.output("blob");
}

export async function exportDOMToPDF(
  elementId: string,
  fileName: string,
  options: { watermark?: boolean } = {},
): Promise<void> {
  const blob = await createPDFBlobFromDOM(elementId, options);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${normalizeFileName(fileName)}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
