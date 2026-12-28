import { ArrowLeft } from 'lucide-react';
import { LazyImage } from './LazyImage';
import { Masonry } from './Masonry';
import { useId, type ReactNode } from 'react';
import { Dialog, ModalFooter } from './Modal';
import sizes from './digestImageSizes.json';
const gallerySizes: Record<string, number[]> = sizes;

function estimateGalleryImageHeight(src: string, width: number) {
  const [imageWidth, imageHeight] = gallerySizes[src] ?? [4, 3];
  return (width * imageHeight) / imageWidth;
}

interface Digest {
  title: string;
  verdict?: string;
  gallery: string[];
  take: string[];
  avoid: string[];
  start?: string;
}
export function ModelDigest({
  detail,
  onClose,
  children,
}: {
  detail: Digest;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <Dialog className="gf-detail" aria-labelledby={titleId} onClose={onClose}>
      <div className="gf-detail-panel">
        <div className="gf-detail-bar">
          <button type="button" className="icon-button" aria-label="Назад" title="Назад" onClick={onClose}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h2 className="gf-detail-title" id={titleId}>
            {detail.title}
          </h2>
        </div>
        <div className="gf-detail-body">
          <div className="gf-detail-gallery">
            {detail.gallery.length ? (
              <div className="gf-detail-gallery-columns">
                <Masonry ordered estimateHeight={estimateGalleryImageHeight}>
                  {detail.gallery.map((src) => (
                    <LazyImage
                      key={src}
                      src={src}
                      width={gallerySizes[src]?.[0]}
                      height={gallerySizes[src]?.[1]}
                      alt=""
                      loading="lazy"
                    />
                  ))}
                </Masonry>
              </div>
            ) : (
              <p className="gf-detail-verdict">Примеры пока не добавлены.</p>
            )}
          </div>
          <div className="gf-detail-copy">
            {detail.verdict && <p className="gf-detail-verdict">{detail.verdict}</p>}
            {[
              { items: detail.take, title: 'Когда брать', cls: 'gf-is-good' },
              { items: detail.avoid, title: 'Когда не брать', cls: 'gf-is-bad' },
            ].map(({ items, title, cls }) => (
              <div key={title}>
                <h3 className="gf-detail-h">{title}</h3>
                <ul className={'gf-detail-list ' + cls}>
                  {items.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
            {detail.start && <p>{detail.start}</p>}
          </div>
        </div>
        {children && <ModalFooter>{children}</ModalFooter>}
      </div>
    </Dialog>
  );
}
