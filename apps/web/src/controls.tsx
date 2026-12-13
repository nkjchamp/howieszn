import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

export function Button({ children, onClick, disabled, variant = 'secondary', className = '', type = 'button' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: 'primary' | 'secondary' | 'quiet' | 'danger'; className?: string; type?: 'button' | 'submit' }) { return <button type={type} className={`button ${variant} ${className}`} disabled={disabled} onClick={onClick}>{children}</button>; }
export const RecoveryContext = createContext({ uncertain: false, pending: false, confirmed: 0, confirm: () => {} });
export function Modal({ title, children, onClose, className = '' }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const recovery = useContext(RecoveryContext), initialConfirmation = useRef(recovery.confirmed);
  useEffect(() => { ref.current?.showModal(); const element = ref.current; const cancel = (event: Event) => { event.preventDefault(); closeRef.current(); }; element?.addEventListener('cancel', cancel); return () => { element?.removeEventListener('cancel', cancel); element?.close(); }; }, []);
  return <dialog ref={ref} className={`modal ${className}`} aria-label={title}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" aria-label={`Close ${title}`} onClick={onClose}>×</button></div>{recovery.uncertain ? <div className="modal-recovery" role="alert"><b>The previous action is not confirmed.</b><p>Your edits are preserved. Confirm its saved result before making another change.</p><Button variant="primary" disabled={recovery.pending} onClick={recovery.confirm}>{recovery.pending ? 'Confirming…' : 'Confirm previous action'}</Button></div> : recovery.confirmed > initialConfirmation.current ? <div className="modal-recovery resolved" role="status">Previous action confirmed. Review the latest saved state before submitting again.</div> : null}{children}</dialog>;
}
