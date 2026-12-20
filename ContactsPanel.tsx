import { Download, ExternalLink, MessageCircle, MessageSquare, Phone, Plus, Star, Trash2, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ContactItem } from '../lib/firebase';
import { importDeviceContacts, triggerUriAction } from '../lib/androidAutomation';

interface ContactsPanelProps {
  contacts: ContactItem[];
  onAdd: (input: { name: string; phone: string; relation?: string; favorite?: boolean }) => Promise<string>;
  onToggleFavorite: (id: string, favorite: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ContactsPanel({ contacts, onAdd, onToggleFavorite, onDelete }: ContactsPanelProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState('Family');
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{ text: string; needsFullMode?: boolean } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleImportPhoneContacts = async () => {
    if (importing) return;
    setImporting(true);
    setImportNotice(null);
    try {
      const res = await importDeviceContacts(contacts, onAdd);
      if (res.ok) {
        if (res.totalSelected === 0) {
          setImportNotice({ text: 'No contacts selected.' });
        } else {
          setImportNotice({
            text:
              res.importedCount > 0
                ? `Imported ${res.importedCount} contact${res.importedCount === 1 ? '' : 's'} from your phone.`
                : 'Selected contacts are already saved.',
          });
        }
      } else {
        setImportNotice({
          text: res.error || 'Could not import phone contacts.',
          needsFullMode: res.needsFullMode,
        });
      }
    } finally {
      setImporting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await onAdd({ name: name.trim(), phone: phone.trim(), relation: relation.trim() });
      setName('');
      setPhone('');
      setShowAdd(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save contact.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#141821] border border-white/[0.08] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base font-semibold text-white">Voice Contacts</h2>
          <p className="text-xs text-slate-400 tabular-nums">
            {contacts.length} saved · Say &ldquo;Call Rahul&rdquo; or &ldquo;राहुललाई कल गर&rdquo;
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleImportPhoneContacts}
            disabled={importing}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#1B202C] hover:bg-[#232A3A] border border-sky-400/25 text-xs font-medium text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-4 h-4" />
            {importing ? 'Importing...' : 'Import Phone'}
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {showAdd ? 'Close' : 'Add Contact'}
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="rounded-xl bg-[#1B202C] border border-sky-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
          <span className="flex-1 min-w-[180px]">{importNotice.text}</span>
          {importNotice.needsFullMode && typeof window !== 'undefined' && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Open Full Mode</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleSubmit} className="p-4 rounded-xl bg-[#1B202C] border border-white/10 space-y-3">
          {formError && <p className="text-xs text-rose-400">{formError}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Name</label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Mom, Rahul"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 block">Phone Number</label>
              <input
                type="tel"
                required
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white font-mono tabular-nums placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300 block">Relation / Group</label>
            <input
              type="text"
              maxLength={60}
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              placeholder="Family, Friend, Work"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors"
          >
            {submitting ? 'Saving...' : 'Save Contact'}
          </button>
        </form>
      )}

      {contacts.length === 0 ? (
        <div className="py-10 text-center space-y-2 border-t border-white/[0.06]">
          <Users className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-300">No contacts saved yet</p>
          <p className="text-xs text-slate-500">
            Add contacts here or tell Ultron &ldquo;Save Mom&apos;s number 9876543210&rdquo;.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {contacts.map((contact) => {
            const cleanDigits = contact.phone.replace(/[^\d]/g, '');
            const dialable = contact.phone.replace(/[^\d+]/g, '');
            return (
              <li key={contact.id} className="py-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(contact.id, !contact.favorite)}
                  aria-label={`Favorite ${contact.name}`}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#1B202C] shrink-0"
                >
                  <Star
                    className={`w-4 h-4 ${
                      contact.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-500'
                    }`}
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100 truncate">{contact.name}</p>
                  <p className="text-xs text-slate-400 truncate font-mono tabular-nums">
                    {contact.phone} · {contact.relation || 'General'}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => triggerUriAction(`tel:${dialable}`)}
                    aria-label={`Call ${contact.name}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white transition-colors"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerUriAction(`sms:${dialable}`)}
                    aria-label={`SMS ${contact.name}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#1B202C] hover:bg-[#232A3A] text-slate-300 transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerUriAction(`https://wa.me/${cleanDigits}`, `https://wa.me/${cleanDigits}`)}
                    aria-label={`WhatsApp ${contact.name}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(contact.id)}
                    aria-label={`Delete ${contact.name}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
