import { Calculator, Delete, X } from 'lucide-react';
import { useState } from 'react';

interface CalculatorModalProps {
  open: boolean;
  onClose: () => void;
}

function evaluateExpression(expr: string): string {
  const sanitized = expr.replace(/[^0-9+\-*/().% ]/g, '').trim();
  if (!sanitized) return '0';
  try {
    const normalized = sanitized.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    const result = Function(`"use strict"; return (${normalized});`)() as unknown;
    if (typeof result === 'number' && Number.isFinite(result)) {
      return String(Math.round(result * 1e10) / 1e10);
    }
    return 'Error';
  } catch {
    return 'Error';
  }
}

const KEYS = [
  'C', '(', ')', '/',
  '7', '8', '9', '*',
  '4', '5', '6', '-',
  '1', '2', '3', '+',
  '0', '.', '%', '=',
];

export function CalculatorModal({ open, onClose }: CalculatorModalProps) {
  const [expr, setExpr] = useState('');
  const [display, setDisplay] = useState('0');

  if (!open) return null;

  const handleKey = (key: string) => {
    if (key === 'C') {
      setExpr('');
      setDisplay('0');
      return;
    }
    if (key === '=') {
      const res = evaluateExpression(expr || display);
      setDisplay(res);
      setExpr(res === 'Error' ? '' : res);
      return;
    }
    const next = expr + key;
    setExpr(next);
    setDisplay(next);
  };

  const handleBackspace = () => {
    const next = expr.slice(0, -1);
    setExpr(next);
    setDisplay(next || '0');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jarvis Calculator"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xs rounded-3xl bg-[#0D121C] border border-sky-400/25 overflow-hidden shadow-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Calculator className="w-4 h-4 text-sky-400" />
            <span>Calculator</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calculator"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-[#141B29] text-slate-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#070A10] border border-white/[0.08] p-4 text-right space-y-1">
          <p className="text-xs font-mono text-slate-400 truncate min-h-[16px]">{expr || ' '}</p>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white"
            >
              <Delete className="w-4 h-4" />
            </button>
            <p className="text-2xl font-mono font-semibold text-white tabular-nums truncate">
              {display}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {KEYS.map((k) => {
            const isOp = ['/', '*', '-', '+', '='].includes(k);
            return (
              <button
                key={k}
                type="button"
                onClick={() => handleKey(k)}
                className={`min-h-[48px] rounded-xl text-base font-mono font-medium transition-colors ${
                  k === '='
                    ? 'bg-sky-600 hover:bg-sky-500 text-white'
                    : isOp
                    ? 'bg-[#192438] hover:bg-[#22314B] text-sky-300'
                    : k === 'C'
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300'
                    : 'bg-[#141B29] hover:bg-[#1B2436] text-slate-100'
                }`}
              >
                {k}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
