/** Small shared UI building blocks: states, buttons, dialogs, form fields, chips. */
import { ReactNode, useEffect, useId, useState } from "react";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button className="btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

/** Renders loading / error / empty states, or the content. */
export function PageState<T>({ state, empty, children }: { state: { data: T; loading: boolean; error: string | null }; empty?: { when: (d: T) => boolean; title: string; hint?: ReactNode }; children: (data: T) => ReactNode }) {
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorBox message={state.error} />;
  if (empty && empty.when(state.data)) return <Empty title={empty.title}>{empty.hint}</Empty>;
  return <>{children(state.data)}</>;
}

export function Banner({ kind, children, onClose }: { kind: "success" | "error" | "info" | "warning"; children: ReactNode; onClose?: () => void }) {
  return (
    <div className={`banner ${kind}`} role={kind === "error" ? "alert" : "status"}>
      <div>{children}</div>
      {onClose && (
        <button className="icon-btn" aria-label="Dismiss" onClick={onClose}>
          ×
        </button>
      )}
    </div>
  );
}

export function Button({ busy, children, variant = "default", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: "default" | "primary" | "danger" | "text" }) {
  return (
    <button {...rest} className={`btn ${variant} ${rest.className ?? ""}`} disabled={rest.disabled || busy} aria-busy={busy}>
      {busy && <span className="spinner small" aria-hidden />}
      {children}
    </button>
  );
}

export function Chip({ label, color }: { label: string; color?: string }) {
  return (
    <span className="chip" style={color ? { borderColor: color, color } : undefined}>
      {label}
    </span>
  );
}

export function Dialog({ title, children, onClose, footer }: { title: string; children: ReactNode; onClose: () => void; footer: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">{footer}</div>
      </div>
    </div>
  );
}

/**
 * Confirmation dialog for consequential actions. When `reasonLabel` is set a
 * reason must be entered; it is passed to onConfirm and recorded in the audit trail.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  reasonLabel,
  reasonOptional,
  onConfirm,
  onClose,
}: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonOptional?: boolean;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsReason = !!reasonLabel && !reasonOptional;
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action failed");
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="text" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={danger ? "danger" : "primary"} busy={busy} disabled={needsReason && !reason.trim()} onClick={confirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div>{message}</div>
      {reasonLabel && <TextArea label={reasonLabel} value={reason} onChange={setReason} required={needsReason} />}
      {error && <Banner kind="error">{error}</Banner>}
    </Dialog>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
}

function FieldWrap({ label, error, hint, required, id, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={`field ${error ? "invalid" : ""}`}>
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      {children}
      {hint && !error && <small className="hint">{hint}</small>}
      {error && (
        <small className="field-error" id={`${id}-error`}>
          {error}
        </small>
      )}
    </div>
  );
}

export function TextField({ value, onChange, type = "text", disabled, placeholder, ...f }: FieldProps & { value: string | number; onChange: (v: string) => void; type?: string; disabled?: boolean; placeholder?: string }) {
  const id = useId();
  return (
    <FieldWrap {...f} id={id}>
      <input id={id} type={type} value={value} disabled={disabled} placeholder={placeholder} required={f.required} aria-invalid={!!f.error} aria-describedby={f.error ? `${id}-error` : undefined} onChange={(e) => onChange(e.target.value)} />
    </FieldWrap>
  );
}

export function TextArea({ value, onChange, rows = 3, ...f }: FieldProps & { value: string; onChange: (v: string) => void; rows?: number }) {
  const id = useId();
  return (
    <FieldWrap {...f} id={id}>
      <textarea id={id} rows={rows} value={value} required={f.required} aria-invalid={!!f.error} onChange={(e) => onChange(e.target.value)} />
    </FieldWrap>
  );
}

export function Select({ value, onChange, options, placeholder = "Select…", disabled, ...f }: FieldProps & { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <FieldWrap {...f} id={id}>
      <select id={id} value={value} disabled={disabled} required={f.required} aria-invalid={!!f.error} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldWrap>
  );
}

export function CheckboxGroup({ value, onChange, options, ...f }: FieldProps & { value: string[]; onChange: (v: string[]) => void; options: Array<{ value: string; label: string }> }) {
  const id = useId();
  return (
    <FieldWrap {...f} id={id}>
      <div className="checks" id={id} role="group" aria-label={f.label}>
        {options.length === 0 && <small className="hint">No options configured.</small>}
        {options.map((o) => (
          <label key={o.value} className="check">
            <input type="checkbox" checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))} />
            {o.label}
          </label>
        ))}
      </div>
    </FieldWrap>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="check toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <small className="hint"> — {hint}</small>}
      </span>
    </label>
  );
}
