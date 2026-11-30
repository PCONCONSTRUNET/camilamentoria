import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Input({ label, hint, error, className = '', id, type, ...rest }: InputProps) {
  const inputId = id ?? rest.name;
  const isPassword = type === 'password';
  const [visible, setVisible] = useState(false);

  return (
    <div className="min-w-0 space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-[#1F1722]">
          {label}
        </label>
      )}
      <div className="relative min-w-0">
        <input
          id={inputId}
          type={isPassword && visible ? 'text' : type}
          className={`w-full min-w-0 max-w-full min-h-[46px] appearance-none box-border rounded-xl border-[1.5px] bg-white px-3.5 py-2.5 text-base md:text-sm text-[#1F1722] placeholder:text-[#9A909D] transition-colors focus:border-[#3E0049] focus:outline-none focus:ring-2 focus:ring-[#3E0049]/15 ${
            isPassword ? 'pr-12' : ''
          } ${error ? 'border-[#9E2A3B]' : 'border-[#CBB9CE]'} ${className}`}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
            className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#665B69] hover:bg-[#FAF6FB] hover:text-[#3E0049]"
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {hint && !error && <p className="text-xs text-[#665B69]">{hint}</p>}
      {error && <p className="text-xs font-medium text-[#9E2A3B]">{error}</p>}
    </div>
  );
}

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
}

export function Textarea({ label, hint, className = '', id, ...rest }: TextareaProps) {
  const inputId = id ?? rest.name;
  return (
    <div className="min-w-0 space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-[#1F1722]">
          {label}
        </label>
      )}
      <textarea
        id={inputId}
        className={`w-full min-w-0 max-w-full box-border rounded-xl border-[1.5px] border-[#CBB9CE] bg-white px-3.5 py-2.5 text-base md:text-sm text-[#1F1722] placeholder:text-[#9A909D] transition-colors focus:border-[#3E0049] focus:outline-none focus:ring-2 focus:ring-[#3E0049]/15 ${className}`}
        {...rest}
      />
      {hint && <p className="text-xs text-[#665B69]">{hint}</p>}
    </div>
  );
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

export function Select({ label, className = '', id, children, ...rest }: SelectProps) {
  const selectId = id ?? rest.name;
  return (
    <div className="min-w-0 space-y-1.5">
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-[#1F1722]">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={`w-full min-w-0 max-w-full min-h-[46px] box-border rounded-xl border-[1.5px] border-[#CBB9CE] bg-white px-3.5 py-2.5 text-base md:text-sm text-[#1F1722] transition-colors focus:border-[#3E0049] focus:outline-none focus:ring-2 focus:ring-[#3E0049]/15 ${className}`}
        {...rest}
      >
        {children}
      </select>
    </div>
  );
}
