import { EmptyState } from "../../components/common/EmptyState";
import { SectionCard } from "../../components/common/SectionCard";
import type { ImageCandidate } from "../../types/api";

type ImageAssistPanelProps = {
  images: ImageCandidate[];
  selectedImageId: string | null;
  onSelect: (imageId: string) => void;
};

function formatImageTime(value: string) {
  if (value.includes("T") && value.length >= 16) {
    return value.slice(11, 16);
  }
  return value.slice(-5);
}

export function ImageAssistPanel({
  images,
  selectedImageId,
  onSelect,
}: ImageAssistPanelProps) {
  if (images.length === 0) {
    return (
      <SectionCard title="效果图方案">
        <EmptyState
          title="暂无图片"
          description="在聊天中请求生成图片后，将在此显示最新图片。"
        />
      </SectionCard>
    );
  }

  const selectedImage = images.find((image) => image.id === selectedImageId) ?? images[0];
  const historyImages = images.filter((image) => image.id !== selectedImage.id);

  return (
    <SectionCard
      title="效果图方案"
      subtitle="大图显示最新生成的图片，历史方案可从右侧切换。"
    >
      <div className="image-assist-layout">
        <article className="image-selected-card image-selected-card-hero">
          <img src={selectedImage.imageUrl} alt={selectedImage.promptSummary} />
        </article>

        <aside className="image-history-rail">
          <div className="image-history-rail-header">
             <strong>历史</strong>
             <span>{images.length}张</span>
          </div>

          <div className="image-history-rail-list">
            <button
              type="button"
              className="image-rail-item image-rail-item-current"
              onClick={() => onSelect(selectedImage.id)}
            >
              <img src={selectedImage.imageUrl} alt={selectedImage.promptSummary} />
              <div className="image-rail-copy">
                 <strong>当前图片</strong>
                <span>{formatImageTime(selectedImage.createdAt)}</span>
              </div>
            </button>

            {historyImages.map((image) => (
              <button
                key={image.id}
                type="button"
                className="image-rail-item"
                onClick={() => onSelect(image.id)}
              >
                <img src={image.imageUrl} alt={image.promptSummary} />
                <div className="image-rail-copy">
                  <strong>{image.promptSummary}</strong>
                  <span>{formatImageTime(image.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </SectionCard>
  );
}
