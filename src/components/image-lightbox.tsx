"use client";

import { useEffect, useId, useRef, useState } from "react";

type ImageLightboxProps = {
  src: string;
  alt: string;
  caption?: string;
  width?: number;
  height?: number;
  id?: string;
  fallbackHref?: string;
  fallbackLinkLabel?: string;
};

export function ImageLightbox({
  src,
  alt,
  caption,
  width,
  height,
  id,
  fallbackHref,
  fallbackLinkLabel = "この画像を含むマニュアルを開く",
}: ImageLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [failedSrc, setFailedSrc] = useState<string>();
  const [isOpen, setIsOpen] = useState(false);
  const captionId = useId();
  const failed = failedSrc === src;

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) dialog.showModal();
    document.body.classList.add("modal-open");

    const handleClose = () => {
      setZoom(1);
      setIsOpen(false);
      document.body.classList.remove("modal-open");
      triggerRef.current?.focus();
    };

    dialog.addEventListener("close", handleClose);
    window.requestAnimationFrame(() => closeRef.current?.focus());
    return () => {
      dialog.removeEventListener("close", handleClose);
      document.body.classList.remove("modal-open");
    };
  }, [isOpen]);

  function open() {
    setIsOpen(true);
  }

  function close() {
    dialogRef.current?.close();
  }

  function moveToCorner(horizontal: "left" | "right", vertical: "top" | "bottom") {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.scrollTo({
      left: horizontal === "left" ? 0 : canvas.scrollWidth,
      top: vertical === "top" ? 0 : canvas.scrollHeight,
      behavior: "instant",
    });
  }

  function resetZoom() {
    setZoom(1);
    canvasRef.current?.scrollTo({ left: 0, top: 0, behavior: "instant" });
  }

  if (failed) {
    return (
      <figure className="manual-image-fallback" id={id} role="status">
        <p>画像を表示できません。Notionの画像URLは更新されることがあります。説明は次のとおりです。</p>
        {caption || alt ? <figcaption>{caption || alt}</figcaption> : null}
        {fallbackHref ? <a href={fallbackHref}>{fallbackLinkLabel}</a> : null}
        <a href={src} target="_blank" rel="noopener noreferrer">画像URLを直接開く</a>
      </figure>
    );
  }

  return (
      <figure className="manual-image" id={id}>
      <button
        ref={triggerRef}
        type="button"
        onClick={open}
        aria-label={`${alt}を大きく表示`}
      >
        {/* Notionの期限付きURLを長期最適化キャッシュしないためnative imgを使用 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
        <span>押して拡大</span>
      </button>
      {caption ? <figcaption id={captionId}>{caption}</figcaption> : null}

      {isOpen ? <dialog
        ref={dialogRef}
        className="image-dialog"
        aria-label={`${alt}の拡大表示`}
        aria-describedby={caption ? captionId : undefined}
      >
        <div className="image-dialog__toolbar">
          <div role="group" aria-label="画像の拡大率">
            <button
              type="button"
              onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))}
              aria-label="縮小"
            >
              −
            </button>
            <button type="button" onClick={resetZoom}>
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((value) => Math.min(3, value + 0.25))}
              aria-label="拡大"
            >
              +
            </button>
          </div>
          <div role="group" aria-label="画像の表示位置">
            <button type="button" onClick={() => moveToCorner("left", "top")} aria-label="左上へ移動">↖</button>
            <button type="button" onClick={() => moveToCorner("right", "top")} aria-label="右上へ移動">↗</button>
            <button type="button" onClick={() => moveToCorner("left", "bottom")} aria-label="左下へ移動">↙</button>
            <button type="button" onClick={() => moveToCorner("right", "bottom")} aria-label="右下へ移動">↘</button>
          </div>
          <button ref={closeRef} type="button" onClick={close}>
            閉じる
          </button>
        </div>
        <div ref={canvasRef} className="image-dialog__canvas">
          <div
            className="image-dialog__scaled-image"
            style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={alt}
              width={width}
              height={height}
            />
          </div>
        </div>
        {caption ? <p>{caption}</p> : null}
      </dialog> : null}
    </figure>
  );
}
