import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Sparkles } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  BILLING_CYCLE_LABELS,
  formatPriceWithCycle,
  MENTORSHIP_FORMAT_LABELS,
  type PublicProduct,
} from '../../lib/api';

interface ProductPlanCardProps {
  product: PublicProduct;
  className?: string;
}

/** Shared public plan/program card used on the Landing Page and Plans Page. */
export function ProductPlanCard({ product: prod, className = '' }: ProductPlanCardProps) {
  return (
    <Card
      padding="none"
      className={`flex h-full w-full flex-col justify-between overflow-hidden ${
        prod.featured
          ? 'border-[#C98C0E] ring-1 ring-[#C98C0E]/35'
          : 'border-[#B69BC0]'
      } ${className}`}
    >
      <div>
        <div className={`h-1.5 w-full ${prod.featured ? 'bg-[#C98C0E]' : 'bg-[#3E0049]'}`} />
        {prod.cover_image_url && (
          <img
            src={prod.cover_image_url}
            alt={prod.name}
            className="h-32 w-full object-cover"
          />
        )}
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {prod.featured ? (
                <Badge tone="gold">Destaque</Badge>
              ) : (
                <Badge tone="plum">Programa</Badge>
              )}
              <Badge tone="neutral">
                {BILLING_CYCLE_LABELS[prod.billing_cycle ?? 'avulsa']}
              </Badge>
            </div>
            <span className="text-[11px] font-medium text-[#594E5C]">
              {prod.access_duration_days ? `${prod.access_duration_days} dias` : 'Contínuo'}
            </span>
          </div>

          <h3 className="mt-2.5 font-display text-xl font-semibold leading-snug text-[#3E0049] sm:text-2xl">
            {prod.name}
          </h3>
          <p className="mt-0.5 text-[11px] font-semibold text-[#A86F05]">
            {MENTORSHIP_FORMAT_LABELS[prod.mentorship_format ?? 'individual']}
          </p>
          <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[#433946] sm:text-[13px]">
            {prod.description}
          </p>

          {prod.individual_mentorships_count > 0 && prod.mentorship_format !== 'conteudo' ? (
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#F4ECF6] px-2.5 py-1 text-[#3E0049]">
                <Sparkles className="h-3 w-3" />
                {prod.individual_mentorships_count} mentoria(s) 1:1
              </span>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#FAF6EC] px-2.5 py-1 text-[#945D06]">
                <BookOpen className="h-3 w-3" />
                Acesso aos cursos • Sem sessões 1:1
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[#E6DFD6] bg-[#FAF8F5] px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#594E5C]">
              Investimento
            </span>
            <span className="whitespace-nowrap text-base font-bold text-[#3E0049] sm:text-lg">
              {formatPriceWithCycle(prod.price_cents, prod.billing_cycle)}
            </span>
          </div>
          <Link to={`/checkout/${prod.slug}`} className="block">
            <Button
              size="md"
              fullWidth
              variant={prod.featured ? 'primary' : 'gold'}
              className="whitespace-nowrap"
            >
              Inscrever-se
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Button>
          </Link>
        </div>
      </div>
    </Card>
  );
}
