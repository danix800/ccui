import React from 'react';
import { useTranslation } from 'react-i18next';
import ImageAttachment from './ImageAttachment.jsx';

/**
 * AttachedImagesBar component for displaying attached images
 * Shows thumbnails with remove buttons and upload/error states
 */
function AttachedImagesBar({
  attachedImages,
  uploadingImages,
  imageErrors,
  onRemoveImage
}) {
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
}

export default React.memo(AttachedImagesBar);
