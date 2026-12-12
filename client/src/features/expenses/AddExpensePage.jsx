import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, ArrowLeft } from 'lucide-react';
import { api } from '../../services/api.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { formatPaise, paiseToRupeesInput, rupeesToPaise } from '../../utils/money.js';
import { previewExpenseTotals } from '../../utils/splitPreview.js';
import { LoadingState, ErrorAlert } from '../../components/UI.jsx';

function makeEmptyItem(members) {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    quantity: 1,
    unitPriceRupees: '',
    splitType: 'equal',
    participants: members.map((m) => ({
      userId: m.id,
      value: '',
      valueRupees: '',
    })),
  };
}

function makeEmptyPayment(defaultPayerId, remainingPaise) {
  return {
    key: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    payerType: 'user',
    paidBy: defaultPayerId || '',
    externalName: '',
    paidToType: 'vendor',
    vendorName: '',
    memberId: '',
    amountRupees: remainingPaise > 0 ? paiseToRupeesInput(remainingPaise) : '',
  };
}

export function AddExpensePage() {
  const { groupId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await api.getGroup(groupId);
        if (!active) return;
        setGroup(data.group);
        setMembers(data.members || []);
        setItems([makeEmptyItem(data.members || [])]);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load group');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [groupId]);

  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m.user])),
    [members]
  );

  const preview = useMemo(() => previewExpenseTotals(items), [items]);

  const enteredVendorPaymentsPaise = useMemo(
    () =>
      payments
        .filter((p) => p.paidToType === 'vendor')
        .reduce((sum, p) => sum + (rupeesToPaise(p.amountRupees) || 0), 0),
    [payments]
  );

  const updateItem = (idx, updater) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? updater(it) : it)));
  };

  const updatePayment = (idx, updater) => {
    setPayments((prev) => prev.map((p, i) => (i === idx ? updater(p) : p)));
  };

  const handleSplitTypeChange = (idx, nextSplitType) => {
    updateItem(idx, (it) => {
      let nextParticipants = it.participants;
      if (nextSplitType === 'assigned') {
        const first =
          it.participants[0] || (members[0] ? { userId: members[0].id, value: 0 } : null);
        nextParticipants = first ? [{ userId: first.userId, value: 0, valueRupees: '' }] : [];
      } else if (nextSplitType === 'percentage' && nextParticipants.length > 0) {
        const even = Number((100 / nextParticipants.length).toFixed(2));
        nextParticipants = nextParticipants.map((p, i) => ({
          ...p,
          value:
            i === nextParticipants.length - 1
              ? Number((100 - even * (nextParticipants.length - 1)).toFixed(2))
              : even,
        }));
      } else if (nextSplitType === 'shares') {
        nextParticipants = nextParticipants.map((p) => ({
          ...p,
          value: p.value > 0 ? p.value : 1,
        }));
      }
      return { ...it, splitType: nextSplitType, participants: nextParticipants };
    });
  };

  const toggleParticipant = (itemIdx, userId) => {
    updateItem(itemIdx, (it) => {
      if (it.splitType === 'assigned') {
        return {
          ...it,
          participants: [{ userId, value: 0, valueRupees: '' }],
        };
      }
      const exists = it.participants.some((p) => p.userId === userId);
      const nextParticipants = exists
        ? it.participants.filter((p) => p.userId !== userId)
        : [
            ...it.participants,
            {
              userId,
              value: it.splitType === 'shares' ? 1 : 0,
              valueRupees: '',
            },
          ];
      return { ...it, participants: nextParticipants };
    });
  };

  const updateParticipantValue = (itemIdx, userId, field, val) => {
    updateItem(itemIdx, (it) => ({
      ...it,
      participants: it.participants.map((p) =>
        p.userId === userId ? { ...p, [field]: val } : p
      ),
    }));
  };

  const handleAddPaymentRow = () => {
    const remaining = Math.max(0, preview.totalAmount - enteredVendorPaymentsPaise);
    const defaultPayer = user?.id || members[0]?.id || '';
    setPayments((prev) => [...prev, makeEmptyPayment(defaultPayer, remaining)]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const itemError = preview.itemPreviews.find((p) => p.error);
    if (itemError) {
      setError(itemError.error);
      return;
    }

    setSubmitting(true);
    try {
      const formattedPayments = payments.map((p) => ({
        payerType: p.payerType,
        ...(p.payerType === 'user'
          ? { paidBy: p.paidBy }
          : { externalPayer: { name: p.externalName, reference: '' } }),
        paidTo:
          p.paidToType === 'vendor'
            ? { type: 'vendor', vendorName: p.vendorName }
            : { type: 'group_member', memberId: p.memberId },
        amount: rupeesToPaise(p.amountRupees),
      }));

      const payload = {
        title,
        description,
        items: items.map((it) => ({
          name: it.name,
          quantity: Number(it.quantity),
          unitPrice: rupeesToPaise(it.unitPriceRupees),
          splitType: it.splitType,
          participants: it.participants.map((p) => ({
            userId: p.userId,
            value:
              it.splitType === 'custom'
                ? rupeesToPaise(p.valueRupees)
                : it.splitType === 'percentage' || it.splitType === 'shares'
                  ? Number(p.value)
                  : 0,
          })),
        })),
        payments: formattedPayments,
      };

      const created = await api.createExpense(groupId, payload);
      navigate(`/expenses/${created.expense.id}`);
    } catch (err) {
      setError(err.message || 'Failed to create expense');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState message="Loading group members..." />;

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to={`/groups/${groupId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to {group?.name || 'Group'}</span>
        </Link>
      </div>

      <div className="page-header">
        <div>
          <h1 className="page-title">Add Expense</h1>
          <p className="page-subtitle">
            Add line items with per-item participants, split methods, and optional instant payments for {group?.name}.
          </p>
        </div>
      </div>

      <form className="form-stack" onSubmit={handleSubmit}>
        <ErrorAlert error={error} onDismiss={() => setError('')} />

        <section className="card">
          <h2 className="card-title">Expense Details</h2>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="exp-title">
                Expense Title
              </label>
              <input
                id="exp-title"
                className="form-control"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Group Dinner"
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="exp-desc">
                Description (optional)
              </label>
              <input
                id="exp-desc"
                className="form-control"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Beachside restaurant bill"
              />
            </div>
          </div>
        </section>

        <section className="form-stack">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Line Items ({items.length})
            </h2>
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => setItems((prev) => [...prev, makeEmptyItem(members)])}
            >
              <Plus size={16} aria-hidden="true" />
              <span>Add Item</span>
            </button>
          </div>

          {items.map((item, idx) => {
            const itemPrev = preview.itemPreviews[idx] || { baseAmount: 0, shares: [], error: null };

            return (
              <div key={item.key} className="card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <strong>
                    Item #{idx + 1} · {formatPaise(itemPrev.baseAmount)}
                  </strong>
                  {items.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove item ${idx + 1}`}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="grid-4" style={{ marginBottom: 14 }}>
                  <div className="form-group">
                    <label className="form-label" htmlFor={`item-name-${idx}`}>
                      Item Name
                    </label>
                    <input
                      id={`item-name-${idx}`}
                      className="form-control"
                      type="text"
                      required
                      value={item.name}
                      onChange={(e) =>
                        updateItem(idx, (it) => ({ ...it, name: e.target.value }))
                      }
                      placeholder="Pizza"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor={`item-qty-${idx}`}>
                      Quantity
                    </label>
                    <input
                      id={`item-qty-${idx}`}
                      className="form-control"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={item.quantity}
                      onChange={(e) =>
                        updateItem(idx, (it) => ({ ...it, quantity: e.target.value }))
                      }
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor={`item-price-${idx}`}>
                      Unit Price (₹)
                    </label>
                    <input
                      id={`item-price-${idx}`}
                      className="form-control"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={item.unitPriceRupees}
                      onChange={(e) =>
                        updateItem(idx, (it) => ({ ...it, unitPriceRupees: e.target.value }))
                      }
                      placeholder="600.00"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor={`item-split-${idx}`}>
                      Split Method
                    </label>
                    <select
                      id={`item-split-${idx}`}
                      className="form-control"
                      value={item.splitType}
                      onChange={(e) => handleSplitTypeChange(idx, e.target.value)}
                    >
                      <option value="equal">Equal</option>
                      <option value="percentage">Percentage (%)</option>
                      <option value="shares">Shares</option>
                      <option value="custom">Custom (₹)</option>
                      <option value="assigned">Assigned (1 person)</option>
                    </select>
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: 12 }}>
                  <span className="form-label">
                    {item.splitType === 'assigned'
                      ? 'Assigned Participant (select 1)'
                      : 'Participants'}
                  </span>
                  <div className="chip-grid">
                    {members.map((m) => {
                      const selected = item.participants.some((p) => p.userId === m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`chip ${selected ? 'selected' : ''}`}
                          onClick={() => toggleParticipant(idx, m.id)}
                        >
                          @{m.user.username}
                        </button>
                      );
                    })}
                  </div>
                  {item.participants.length === 0 && (
                    <span className="field-error">Select at least one participant</span>
                  )}
                </div>

                {item.splitType !== 'equal' &&
                  item.splitType !== 'assigned' &&
                  item.participants.length > 0 && (
                    <div className="grid-3" style={{ marginBottom: 12 }}>
                      {item.participants.map((p) => {
                        const u = memberMap.get(p.userId);
                        return (
                          <div key={p.userId} className="form-group">
                            <label
                              className="form-label"
                              htmlFor={`item-${idx}-p-${p.userId}`}
                            >
                              @{u?.username}{' '}
                              {item.splitType === 'percentage'
                                ? '(%)'
                                : item.splitType === 'shares'
                                  ? '(shares)'
                                  : '(₹)'}
                            </label>
                            <input
                              id={`item-${idx}-p-${p.userId}`}
                              className="form-control"
                              type="number"
                              min={item.splitType === 'shares' ? '0.01' : '0'}
                              step="0.01"
                              value={
                                item.splitType === 'custom' ? p.valueRupees : p.value
                              }
                              onChange={(e) =>
                                updateParticipantValue(
                                  idx,
                                  p.userId,
                                  item.splitType === 'custom' ? 'valueRupees' : 'value',
                                  e.target.value
                                )
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                {itemPrev.error && (
                  <div className="field-error" style={{ marginBottom: 8 }}>
                    {itemPrev.error}
                  </div>
                )}

                {itemPrev.shares.length > 0 && (
                  <div
                    style={{
                      background: 'var(--background)',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div className="stat-label" style={{ marginBottom: 6 }}>
                      Calculated Item Breakdown
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.88rem' }}>
                      {itemPrev.shares.map((s) => (
                        <span key={s.userId}>
                          <strong>@{memberMap.get(s.userId)?.username}</strong>:{' '}
                          {formatPaise(s.baseShare)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        <section className="card">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 12,
            }}
          >
            <div>
              <h2 className="card-title" style={{ margin: 0 }}>
                Payments Made Now (Optional)
              </h2>
              <div className="text-muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
                Capture members paying the vendor or another member immediately, or leave empty to record payments later.
              </div>
            </div>
            <button type="button" className="btn btn-soft" onClick={handleAddPaymentRow}>
              <Plus size={16} aria-hidden="true" />
              <span>Add Payment</span>
            </button>
          </div>

          {payments.length === 0 ? (
            <div className="text-muted" style={{ fontSize: '0.88rem' }}>
              No instant payments added. You can record payments later on the Expense Details page.
            </div>
          ) : (
            <div className="form-stack">
              {payments.map((pay, pIdx) => (
                <div
                  key={pay.key}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 14,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <strong>Payment #{pIdx + 1}</strong>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setPayments((prev) => prev.filter((_, i) => i !== pIdx))
                      }
                      aria-label={`Remove payment ${pIdx + 1}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>

                  <div className="grid-2" style={{ marginBottom: 10 }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor={`init-pay-type-${pIdx}`}>
                        Payer Type
                      </label>
                      <select
                        id={`init-pay-type-${pIdx}`}
                        className="form-control"
                        value={pay.payerType}
                        onChange={(e) =>
                          updatePayment(pIdx, (p) => ({ ...p, payerType: e.target.value }))
                        }
                      >
                        <option value="user">Group Member</option>
                        <option value="external">External Payer</option>
                      </select>
                    </div>

                    {pay.payerType === 'user' ? (
                      <div className="form-group">
                        <label className="form-label" htmlFor={`init-pay-by-${pIdx}`}>
                          Paid By
                        </label>
                        <select
                          id={`init-pay-by-${pIdx}`}
                          className="form-control"
                          required
                          value={pay.paidBy}
                          onChange={(e) =>
                            updatePayment(pIdx, (p) => ({ ...p, paidBy: e.target.value }))
                          }
                        >
                          <option value="">Select payer...</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              @{m.user.username} ({m.user.displayName})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="form-group">
                        <label className="form-label" htmlFor={`init-pay-ext-${pIdx}`}>
                          External Payer Name
                        </label>
                        <input
                          id={`init-pay-ext-${pIdx}`}
                          className="form-control"
                          type="text"
                          required
                          value={pay.externalName}
                          onChange={(e) =>
                            updatePayment(pIdx, (p) => ({ ...p, externalName: e.target.value }))
                          }
                          placeholder="e.g. Company Card"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid-3">
                    <div className="form-group">
                      <label className="form-label" htmlFor={`init-pay-totype-${pIdx}`}>
                        Paid To
                      </label>
                      <select
                        id={`init-pay-totype-${pIdx}`}
                        className="form-control"
                        value={pay.paidToType}
                        onChange={(e) =>
                          updatePayment(pIdx, (p) => ({ ...p, paidToType: e.target.value }))
                        }
                      >
                        <option value="vendor">Vendor / Merchant</option>
                        <option value="group_member">Group Member</option>
                      </select>
                    </div>

                    {pay.paidToType === 'vendor' ? (
                      <div className="form-group">
                        <label className="form-label" htmlFor={`init-pay-vendor-${pIdx}`}>
                          Vendor Name
                        </label>
                        <input
                          id={`init-pay-vendor-${pIdx}`}
                          className="form-control"
                          type="text"
                          required
                          value={pay.vendorName}
                          onChange={(e) =>
                            updatePayment(pIdx, (p) => ({ ...p, vendorName: e.target.value }))
                          }
                          placeholder="e.g. Beachside Restaurant"
                        />
                      </div>
                    ) : (
                      <div className="form-group">
                        <label className="form-label" htmlFor={`init-pay-member-${pIdx}`}>
                          Recipient Member
                        </label>
                        <select
                          id={`init-pay-member-${pIdx}`}
                          className="form-control"
                          required
                          value={pay.memberId}
                          onChange={(e) =>
                            updatePayment(pIdx, (p) => ({ ...p, memberId: e.target.value }))
                          }
                        >
                          <option value="">Select member...</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              @{m.user.username}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="form-group">
                      <label className="form-label" htmlFor={`init-pay-amt-${pIdx}`}>
                        Amount (₹)
                      </label>
                      <input
                        id={`init-pay-amt-${pIdx}`}
                        className="form-control"
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={pay.amountRupees}
                        onChange={(e) =>
                          updatePayment(pIdx, (p) => ({ ...p, amountRupees: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Calculated Summary Preview</h2>
          <div className="grid-2" style={{ marginBottom: 14 }}>
            <div className="stat-card">
              <div className="stat-label">Items Count</div>
              <div className="stat-value">{items.length}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Expense Total</div>
              <div className="stat-value" style={{ color: 'var(--primary)' }}>
                {formatPaise(preview.totalAmount)}
              </div>
            </div>
          </div>

          {preview.participantTotals.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div className="stat-label" style={{ marginBottom: 6 }}>
                Participant Share Preview
              </div>
              <div className="chip-grid">
                {preview.participantTotals.map((pt) => (
                  <span key={pt.userId} className="badge badge-primary">
                    @{memberMap.get(pt.userId)?.username}: {formatPaise(pt.estimatedShare)}
                  </span>
                ))}
              </div>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Saving Expense...' : 'Save Expense'}
          </button>
        </section>
      </form>
    </div>
  );
}
