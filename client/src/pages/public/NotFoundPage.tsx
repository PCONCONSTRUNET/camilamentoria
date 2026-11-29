import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Home } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import './NotFoundPage.css';

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col justify-between bg-[#FAF8F5] px-4 py-8 text-[#1F1722] sm:px-6">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between">
        <Link to="/" className="inline-flex items-center focus:outline-none">
          <BrandLogo size="sm" />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E1D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#3E0049] shadow-xs transition hover:border-[#3E0049]/30 hover:bg-[#FAF6FB]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Início
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-col items-center py-6 text-center">
        <div className="nf404-tv-stage" aria-hidden="true">
          <div className="main_wrapper">
            <div className="main">
              <div className="antenna">
                <div className="antenna_shadow" />
                <div className="a1" />
                <div className="a1d" />
                <div className="a2" />
                <div className="a2d" />
                <div className="a_base" />
              </div>
              <div className="tv">
                <div className="cruve">
                  <svg
                    xmlSpace="preserve"
                    viewBox="0 0 189.929 189.929"
                    xmlnsXlink="http://www.w3.org/1999/xlink"
                    xmlns="http://www.w3.org/2000/svg"
                    version="1.1"
                    className="curve_svg"
                  >
                    <path d="M70.343,70.343c-30.554,30.553-44.806,72.7-39.102,115.635l-29.738,3.951C-5.442,137.659,11.917,86.34,49.129,49.13C86.34,11.918,137.664-5.445,189.928,1.502l-3.95,29.738C143.041,25.54,100.895,39.789,70.343,70.343z" />
                  </svg>
                </div>
                <div className="display_div">
                  <div className="screen_out">
                    <div className="screen_out1">
                      <div className="screen">
                        <span className="notfound_text">No Signal!</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="lines">
                  <div className="line1" />
                  <div className="line2" />
                  <div className="line3" />
                </div>
                <div className="buttons_div">
                  <div className="b1">
                    <div />
                  </div>
                  <div className="b2" />
                  <div className="speakers">
                    <div className="g1">
                      <div className="g11" />
                      <div className="g12" />
                      <div className="g13" />
                    </div>
                    <div className="g" />
                    <div className="g" />
                  </div>
                </div>
              </div>
              <div className="bottom">
                <div className="base1" />
                <div className="base2" />
                <div className="base3" />
              </div>
            </div>
          </div>
        </div>

        <span className="mt-2 inline-flex items-center rounded-full border border-[#E8E1D9] bg-white px-3.5 py-1 text-[11px] font-bold tracking-[0.18em] text-[#A86F05] uppercase shadow-2xs">
          Erro 404
        </span>
        <h1 className="font-display mt-3 text-3xl font-semibold text-[#3E0049] sm:text-4xl">
          Página não encontrada
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-[#665B69]">
          Parece que este canal saiu do ar ou o endereço digitado não existe. Volte para a página
          inicial para continuar sua jornada.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#3E0049] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#550A63]"
          >
            <Home className="h-4 w-4" />
            Voltar para o início
          </Link>
          <Link
            to="/membros/login"
            className="inline-flex items-center justify-center rounded-2xl border border-[#D4C4D8] bg-white px-5 py-3 text-sm font-semibold text-[#3E0049] transition hover:bg-[#FAF6FB]"
          >
            Área de membros
          </Link>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-4xl text-center text-xs text-[#665B69]">
        Camila Integrativa Mentoria
      </footer>
    </div>
  );
}
