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
          {attachedImages.map((file) => (
            <ImageAttachment
              key={file.name}
              file={file}
              onRemove={onRemoveImage}
              uploading={uploadingImages.get(file.name)}
              error={imageErrors.get(file.name)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default React.memo(AttachedImagesBar);
