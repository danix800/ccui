import { Pencil } from 'lucide-react';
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
  onEditImage?: (fileId: string) => void;
  uploadingImages: Map<string, boolean>;
}

/**
 * AttachedImagesBar component for displaying attached images
 * Shows thumbnails with remove buttons, edit buttons, and upload/error states
 */
const AttachedImagesBar: React.FC<AttachedImagesBarProps> = ({
  attachedImages,
  uploadingImages,
  imageErrors,
  onRemoveImage,
  onEditImage,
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
