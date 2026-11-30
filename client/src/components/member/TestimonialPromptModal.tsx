import React, { useEffect, useState } from 'react';
import { Camera, Sparkles, Star, X } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input, Textarea } from '../ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export interface MemberTestimonialPrompt {
  eligible: boolean;
  canSubmit?: boolean;
  hasCertificate: boolean;
  submitted: {
    id: string;
    author_name?: string;
    rating: number;
    author_role: string;
    quote: string;
    photos?: string[];
    status: string;
    featured: boolean;
  } | null;
}

interface TestimonialPromptModalProps {
  open: boolean;
  defaultAuthorName?: string;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}

export function TestimonialPromptModal({
  open,
  defaultAuthorName = '',
  onClose,
  onSubmitted,
}: TestimonialPromptModalProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const effectiveDefaultName = defaultAuthorName || user?.fullName || '';
  const [authorName, setAuthorName] = useState(effectiveDefaultName);
  const [rating, setRating] = useState(5);
  const [authorRole, setAuthorRole] = useState('');
  const [quote, setQuote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && effectiveDefaultName && !authorName) {
      setAuthorName(effectiveDefaultName);
    }
  }, [open, effectiveDefaultName, authorName]);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (photos.length >= 2) {
      showToast('Você pode enviar no máximo 2 fotos.', 'info');
      return;
    }

    setUploadingPhoto(true);
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'testimonial-photo',
        presignEndpoint: '/api/member/uploads/presign',
        fallbackEndpoint: '/api/member/testimonial-photo',
        fallbackFieldName: 'file',
      });
      if (res.url) {
        setPhotos((prev) => [...prev, res.url!].slice(0, 2));
        showToast('Foto adicionada ao seu feedback!', 'success');
      } else {
        showToast('Não foi possível obter a URL da foto.', 'error');
      }
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro ao enviar foto.',
        'error',
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/member/testimonial', {
        method: 'POST',
        body: JSON.stringify({
          authorName: authorName.trim() || defaultAuthorName,
          rating,
          authorRole,
          quote,
          photos,
        }),
      });
      showToast('Feedback enviado! A Camila receberá para aprovação e publicação.', 'success');
      setQuote('');
      setAuthorRole('');
      setPhotos([]);
      await onSubmitted();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao enviar avaliação.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={() => !submitting && !uploadingPhoto && onClose()}
      title="Enviar Feedback & Avaliação"
      subtitle="Avalie sua experiência com até 5 estrelas, seu nome e fotos opcionais."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#3E0049]">Sua nota (1 a 5 estrelas)</p>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setRating(value)}
                aria-label={`${value} estrelas`}
                className={`flex h-11 w-11 items-center justify-center rounded-xl border transition ${
                  value <= rating
                    ? 'border-[#E5C57B] bg-[#FBF4E3] text-[#C98C0E]'
                    : 'border-[#E8E1D9] bg-white text-[#9A909D]'
                }`}
              >
                <Star className={`h-5 w-5 ${value <= rating ? 'fill-[#C98C0E]' : ''}`} />
              </button>
            ))}
            <span className="ml-1 text-xs font-bold text-[#A86F05]">{rating}/5</span>
          </div>
        </div>

        <Input
          label="Seu nome"
          placeholder="Como deseja ser identificada"
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          required
        />

        <Input
          label="Como gostaria de aparecer (opcional)"
          placeholder="Ex.: Psicóloga, Empresária ou Aluna Turma 2026"
          value={authorRole}
          onChange={(e) => setAuthorRole(e.target.value)}
        />

        <Textarea
          label="Seu feedback sobre a mentoria"
          rows={4}
          placeholder="Compartilhe com suas palavras como tem sido sua experiência..."
          value={quote}
          onChange={(e) => setQuote(e.target.value)}
          required
        />

        <div className="space-y-2 rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#3E0049]">
                Fotos (opcional • {photos.length}/2)
              </p>
              <p className="text-[11px] text-[#665B69]">
                Sem obrigação — se quiser, anexe até 2 fotos do seu momento ou resultado.
              </p>
            </div>
            {photos.length < 2 && (
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#DFD2E3] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:bg-[#FAF5FC]">
                <Camera className="h-3.5 w-3.5" />
                {uploadingPhoto ? 'Enviando...' : 'Adicionar foto'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={uploadingPhoto || submitting}
                  onChange={(e) => void handlePhotoUpload(e)}
                />
              </label>
            )}
          </div>

          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {photos.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className="relative overflow-hidden rounded-xl border border-[#DFD2E3] bg-white"
                >
                  <img
                    src={url}
                    alt={`Foto do feedback ${idx + 1}`}
                    className="h-28 w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remover foto ${idx + 1}`}
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white transition hover:bg-black/85"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={submitting || uploadingPhoto}
            onClick={onClose}
          >
            Agora não
          </Button>
          <Button type="submit" loading={submitting || uploadingPhoto}>
            <Sparkles className="h-4 w-4" />
            Enviar feedback
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
