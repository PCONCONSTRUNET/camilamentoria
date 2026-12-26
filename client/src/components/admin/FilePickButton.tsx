import React from 'react';
import { Upload } from 'lucide-react';

interface FilePickButtonProps {
  label: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onPick: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/** Full-width button that opens the file picker of the computer or phone. */
export function FilePickButton({ label, accept, multiple, disabled, onPick }: FilePickButtonProps) {
  return (
    <label
      className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#B69BC0] bg-white px-4 text-sm font-semibold text-[#3E0049] transition focus-within:ring-2 focus-within:ring-[#3E0049]/40 ${
        disabled ? 'opacity-50' : 'cursor-pointer hover:border-[#3E0049] hover:bg-[#FAF6FB]'
      }`}
    >
      <Upload className="h-4 w-4 shrink-0" />
      {label}
      <input
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          onPick(e);
          e.target.value = '';
        }}
      />
    </label>
  );
}
