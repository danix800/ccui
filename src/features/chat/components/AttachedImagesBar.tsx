import { Pencil } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import ImageAttachment from '@/features/chat/components/ImageAttachment';
import VideoAttachment from '@/features/chat/components/VideoAttachment';

import type { AttachedVideoItem } from '@/hooks/useVideoAttachments';

/** Attached image item */
interface AttachedImage {
  id: string;
  file: File;
}

interface AttachedImagesBarProps {
  attachedImages: AttachedImage[];
  imageErrors: Map<string, string>;
  onRemoveImage: (fileId: string) => void;
  onEditImage?: (fileId: string) => void;
  uploadingImages: Map<string, boolean>;
  attachedVideo?: AttachedVideoItem | null;
  videoUploading?: boolean;
  videoProcessingStatus?: string | null;
  videoError?: string | null;
  onRemoveVideo?: () => void;
}

/**
 * AttachedImagesBar component for displaying attached images and video
 * Shows thumbnails with remove buttons, edit buttons, and upload/error states
 */
const AttachedImagesBar: React.FC<AttachedImagesBarProps> = ({
  attachedImages,
  uploadingImages,
  imageErrors,
  onRemoveImage,
  onEditImage,
  attachedVideo,
  videoUploading,
  videoProcessingStatus,
  videoError,
  onRemoveVideo,
}) => {
  const { t } = useTranslation('chat');

  const hasImages = attachedImages.length > 0;
  const hasVideo = !!attachedVideo;

  if (!hasImages && !hasVideo) {
    return null;
  }

  return (
    <div className="mb-3">
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-600 p-3">
        <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
          {hasImages && hasVideo
            ? t('input.attachedMedia', 'Attached media')
            : hasVideo
              ? t('input.attachedVideo', 'Attached video')
              : t('input.attachedImages', { count: attachedImages.length })}
        </div>
        <div className="flex flex-wrap gap-2">
          {attachedVideo && onRemoveVideo && (
            <VideoAttachment
              file={attachedVideo.file}
              fileId={attachedVideo.id}
              onRemove={() => onRemoveVideo()}
              uploading={videoUploading}
              processingStatus={videoProcessingStatus}
              error={videoError}
            />
          )}
          {attachedImages.map((item) => (
            <div key={item.id} className="relative group/edit">
              <ImageAttachment
                file={item.file}
                fileId={item.id}
                onRemove={onRemoveImage}
                uploading={uploadingImages.get(item.id)}
                error={imageErrors.get(item.id)}
              />
              {/* Edit button overlay */}
              {onEditImage && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditImage(item.id);
                  }}
                  className="absolute -bottom-1 -right-1 bg-blue-500 text-white rounded-full p-1 opacity-0 group-hover/edit:opacity-100 transition-opacity z-10"
                  title={t('input.editImage', 'Edit in Canvas')}
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default React.memo(AttachedImagesBar);
