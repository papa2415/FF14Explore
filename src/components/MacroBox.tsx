import { useState } from 'react';

export function MacroBox({ index, total, text }: { index: number; total: number; text: string }) {
  const [copied, setCopied] = useState(false);
  const lines = text.split('\n').length;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 不支援 clipboard API 時退回選取文字
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="macro-box">
      <div className="macro-head">
        <span>
          巨集 {index + 1}
          {total > 1 && ` / ${total}`} <span className="muted">（{lines} 行）</span>
        </span>
        <button onClick={copy} className={copied ? 'copied' : ''}>
          {copied ? '已複製' : '複製'}
        </button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}
