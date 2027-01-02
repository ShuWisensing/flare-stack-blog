import ZoomableImage from "./zoomable-image";

export function ImageDisplay({
  src,
  alt,
  width,
  height,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}) {
  return (
    <figure className="not-prose my-6">
      <ZoomableImage src={src} alt={alt} width={width} height={height} />
      {alt && (
        <figcaption className="text-center text-sm mt-3 fuwari-text-50">
          {alt}
        </figcaption>
      )}
    </figure>
  );
}
