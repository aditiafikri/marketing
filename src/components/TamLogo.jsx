import React from 'react';

export default function TamLogo({ light = false, compact = false, title = null, subtitle = null }) {
  return (
    <div className="inline-flex items-center gap-2.5 min-w-0 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-blue-600/20">
        <img
          src="/images/logo-tam.png"
          alt="Logo PO TAM"
          className="h-full w-full object-contain"
        />
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          {title ? (
            <>
              <div
                className={`text-[12px] font-extrabold tracking-tight whitespace-nowrap truncate ${
                  light ? 'text-white' : 'text-slate-900'
                }`}
              >
                {title}
              </div>
              {subtitle && (
                <div
                  className={`mt-0.5 text-[11px] font-semibold truncate ${
                    light ? 'text-sky-300' : 'text-blue-600'
                  }`}
                >
                  {subtitle}
                </div>
              )}
            </>
          ) : (
            <>
              <div
                className={`text-lg font-extrabold tracking-tight ${
                  light ? 'text-white' : 'text-slate-900'
                }`}
              >
                TAM <span className={light ? 'text-sky-400' : 'text-blue-700'}>PARIWISATA</span>
              </div>
              <div
                className={`text-[10px] font-semibold uppercase tracking-[0.14em] whitespace-nowrap ${
                  light ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                PT Tunas Antarnusa Muda
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
