import React from 'react';
import { useTranslation } from 'react-i18next';

import ImageAttachment from '@/features/chat/components/ImageAttachment';

/** Attached image item */
interface AttachedImage {
  id: string;
  file: File;
}

interface AttachedImagesBarProps {
  attachedImages: AttachedImage[];
  imageErrors: Map<string, string>;
  onRemoveImage: (fileId: string) => void;
  uploadingImages: Map<string, boolean>;
}

/**
 * AttachedImagesBar component for displaying attached images
 * Shows thumbnails with remove buttons and upload/error states
 */
const AttachedImagesBar: React.FC<AttachedImagesBarProps> = ({
  attachedImages,
  uploadingImages,
  imageErrors,
  onRemoveImage,
}) => {
  const { t } = useTranslation('chat');

  if (attachedImages.length === 0) {
    return null;
  }

  return (
    <div className="mb-3">
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-600 p-3">
        <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
          {t('input.attachedImages', { count: attachedImages.length })}
        </div>
        <div className="flex flex-wrap gap-2">
          {attachedImages.map((item) => (
            <ImageAttachment
              key={item.id}
              file={item.file}
              fileId={item.id}
              onRemove={onRemoveImage}
              uploading={uploadingImages.get(item.id)}
              error={imageErrors.get(item.id)}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default React.memo(AttachedImagesBar);
