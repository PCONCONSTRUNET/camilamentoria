import React, { useState } from 'react';
import { Sparkles, Star } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input, Textarea } from '../ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

export interface MemberTestimonialPrompt {
  eligible: boolean;
  hasCertificate: boolean;
  submitted: {
    id: string;
    rating: number;
    author_role: string;
    quote: string;
    status: string;
    featured: boolean;
  } | null;
}

interface TestimonialPromptModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}

export function TestimonialPromptModal({
  open,
  onClose,
  onSubmitted,
}: TestimonialPromptModalProps) {
  const { showToast } = useToast();
  const [rating, setRating] = useState(5);
  const [authorRole, setAuthorRole] = useState('');
  const [quote, setQuote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/member/testimonial', {
        method: 'POST',
        body: JSON.stringify({ rating, authorRole, quote }),
      });
      showToast('Depoimento enviado! A Camila receberá para aprovação e publicação.', 'success');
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
      onClose={onClose}
      title="Avaliar Mentoria & Enviar Depoimento"
      subtitle="Sua experiência inspira novas alunas e ajuda a aprimorar a Mentoria ELO."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#3E0049]">Qual sua nota para a mentoria?</p>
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
          label="Como gostaria de aparecer (opcional)"
          placeholder="Ex.: Psicóloga, Empresária ou Aluna Turma 2026"
          value={authorRole}
          onChange={(e) => setAuthorRole(e.target.value)}
        />

        <Textarea
          label="Conte como a mentoria ajudou você"
          rows={4}
          placeholder="Compartilhe com suas palavras o que mudou ao longo das suas sessões..."
          value={quote}
          onChange={(e) => setQuote(e.target.value)}
          required
        />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Agora não
          </Button>
          <Button type="submit" loading={submitting}>
            <Sparkles className="h-4 w-4" />
            Enviar depoimento
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
