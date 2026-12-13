import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, TrendingUp, Wallet, Settings, Plus } from 'lucide-react';
import { AppView } from '../types';

interface Props {
  currentView: AppView;
  onChangeView: (view: AppView) => void;
  onInvestmentClick?: () => void;
  labels: {
    home: string;
    invest: string;
    wallet: string;
    config: string;
    moto?: string;
  };
}

// Tempo parado depois da rolagem pra barra voltar ao tamanho normal.
const EXPAND_AFTER_IDLE_MS = 1100;

// Faíscas do pop de fogo ao trocar de aba: direção, atraso e tamanho.
const EMBERS = [
  { x: -16, y: -24, delay: 0, size: 5 },
  { x: -7, y: -32, delay: 40, size: 4 },
  { x: 3, y: -36, delay: 0, size: 6 },
  { x: 12, y: -28, delay: 60, size: 4 },
  { x: 19, y: -18, delay: 20, size: 5 },
  { x: -20, y: -10, delay: 80, size: 4 },
  { x: 22, y: -6, delay: 90, size: 4 },
  { x: 0, y: -22, delay: 110, size: 3 },
];

const BottomNav: React.FC<Props> = ({ currentView, onChangeView, labels }) => {
  // Ao rolar a tela, a barra encolhe pra uma bolha só com o ícone da
  // página atual; parou de rolar (ou tocou nela), ela expande de volta.
  const [isCollapsed, setIsCollapsed] = useState(false);
  const expandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(new WeakMap<Element, number>());

  useEffect(() => {
    const scheduleExpand = () => {
      if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
      expandTimerRef.current = setTimeout(() => setIsCollapsed(false), EXPAND_AFTER_IDLE_MS);
    };

    const handleScroll = (event: Event) => {
      const target = event.target;
      const el = target === document
        ? document.scrollingElement
        : target instanceof Element
          ? target
          : null;
      if (!el) return;
      // Rolagem dentro de modal (overlay fixo) não mexe na barra.
      if (el.closest('.fixed')) return;

      const top = el.scrollTop;
      const lastTop = lastScrollTopRef.current.get(el) ?? top;
      lastScrollTopRef.current.set(el, top);
      // Só rolagem vertical de verdade (ignora carrossel horizontal etc.).
      if (Math.abs(top - lastTop) < 2) return;

      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (top <= 4) {
          if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
          setIsCollapsed(false);
        } else {
          setIsCollapsed(true);
          scheduleExpand();
        }
      });
    };

    document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', handleScroll, { capture: true });
      if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Trocou de página, barra volta inteira (ajuste durante o render,
  // sem useEffect pós-commit).
  const [prevView, setPrevView] = useState(currentView);
  if (prevView !== currentView) {
    setPrevView(currentView);
    setIsCollapsed(false);
  }

  const items: { view: AppView; label: string; Icon: typeof LayoutGrid; tourId: string; strokeWidth?: number }[] = [
    { view: 'home', label: labels.home, Icon: LayoutGrid, tourId: 'nav-home' },
    { view: 'investments', label: labels.invest, Icon: TrendingUp, tourId: 'nav-investments' },
    { view: 'motorcycle', label: labels.moto || 'GARAGEM', Icon: Plus, tourId: 'nav-motorcycle', strokeWidth: 2.5 },
    { view: 'long-term', label: labels.wallet, Icon: Wallet, tourId: 'nav-wallet' },
    { view: 'settings', label: labels.config, Icon: Settings, tourId: 'nav-settings' },
  ];

  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? 'w-[4.75rem]' : 'w-[92%] max-w-md'
      }`}
      data-tour-id="bottom-nav"
      data-collapsed={isCollapsed || undefined}
      onClickCapture={(e) => {
        // Tocou na bolha: só expande, sem navegar.
        if (isCollapsed) {
          e.preventDefault();
          e.stopPropagation();
          if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
          setIsCollapsed(false);
        }
      }}
    >
      <div
        className={`bg-[#1c1c1e] border border-white/5 flex items-center shadow-2xl shadow-black/50 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isCollapsed
            ? 'h-[4.75rem] px-2 rounded-full justify-center'
            : 'h-20 px-4 sm:px-6 rounded-[1.5rem] justify-between'
        }`}
      >
        {items.map(({ view, label, Icon, tourId, strokeWidth }) => {
          const isActive = currentView === view;
          if (isActive) {
            return (
              <button
                key={view}
                data-tour-id={tourId}
                aria-label={label}
                aria-current="page"
                className={`relative bg-[#0a0a0b] flex items-center justify-center shadow-lg border border-white/5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isCollapsed
                    ? 'h-14 w-14 px-0 gap-0 rounded-full'
                    : 'h-14 px-4 sm:px-5 gap-2.5 rounded-2xl'
                }`}
              >
                {/* key por view: remonta a cada troca de aba e roda o pop de fogo uma vez */}
                <span key={`burst-${view}`} className="relative flex items-center justify-center shrink-0" aria-hidden="true">
                  <span className="flow-nav-flame-ring" />
                  <span className="flow-nav-flame-ring flow-nav-flame-ring-delayed" />
                  {EMBERS.map((ember, i) => (
                    <span
                      key={i}
                      className="flow-nav-ember"
                      style={{
                        width: ember.size,
                        height: ember.size,
                        animationDelay: `${ember.delay}ms`,
                        '--ember-x': `${ember.x}px`,
                        '--ember-y': `${ember.y}px`,
                      } as React.CSSProperties}
                    />
                  ))}
                  <Icon
                    className={`flow-nav-icon-pop text-accent shrink-0 transition-all duration-300 ${isCollapsed ? 'w-7 h-7' : 'w-6 h-6'}`}
                    strokeWidth={strokeWidth}
                  />
                </span>
                <span
                  className={`text-accent font-bold text-sm tracking-wide whitespace-nowrap overflow-hidden transition-all duration-200 ${
                    isCollapsed ? 'max-w-0 opacity-0' : 'max-w-[7rem] opacity-100'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          }
          return (
            <button
              key={view}
              data-tour-id={tourId}
              onClick={() => onChangeView(view)}
              className={`flex items-center justify-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                view === 'motorcycle' ? 'text-gray-400' : 'text-gray-500'
              } hover:text-white ${
                isCollapsed
                  ? 'w-0 max-w-0 p-0 opacity-0 scale-50 pointer-events-none'
                  : 'max-w-[3.5rem] p-2.5 sm:p-3 opacity-100 scale-100'
              }`}
              title={label}
              aria-label={label}
              tabIndex={isCollapsed ? -1 : undefined}
            >
              <Icon className="w-7 h-7 shrink-0" strokeWidth={strokeWidth} />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default React.memo(BottomNav);
