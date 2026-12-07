import { useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';

interface RefineBarProps {
  refining: boolean;
  refineReply: string | null;
  onRefine: (instruction: string) => void;
}

const QUICK_CHIPS = [
  '压低预算到150内',
  '避开周日公休门店',
  '改成雨天室内优先',
  '拆成2天慢逛',
  '少走路减少折返',
];

export function RefineBar({ refining, refineReply, onRefine }: RefineBarProps) {
  const [input, setInput] = useState('');

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || refining) return;
    onRefine(trimmed);
    setInput('');
  };

  return (
    <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-2.5">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800">
          <Sparkles className="h-3 w-3 text-rose-500" />
          <span>对话微调当前路线（不重跑全网搜索）</span>
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
        className="flex items-center gap-1.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={refining}
          placeholder="如：压低预算 / 避开公休 / 下雨改室内 / 拆成2天"
          className="min-w-0 flex-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-rose-400"
        />
        <button
          type="submit"
          disabled={refining || !input.trim()}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-600 disabled:opacity-50"
        >
          {refining ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Send className="h-3 w-3" />
          )}
          <span>{refining ? '调整中' : '微调'}</span>
        </button>
      </form>

      <div className="mt-1.5 flex flex-wrap gap-1">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={refining}
            onClick={() => submit(chip)}
            className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-rose-200/70 transition hover:bg-rose-500 hover:text-white disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {refineReply && (
        <div className="mt-2 rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700 ring-1 ring-rose-200/70">
          <span className="font-bold text-rose-600">AI 调整说明：</span>
          {refineReply}
        </div>
      )}
    </div>
  );
}
