import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Store,
  Tag,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface MarketplaceItemRecord {
  id: string;
  title: string;
  category: string;
  seller_name: string;
  description: string;
  price_credits: number;
  price_cad: number;
  license_terms: string;
  preview_url: string;
  sales_count: number;
  created_at?: string;
}

interface MarketplaceOrderRecord {
  id: string;
  item_id: string;
  credits_spent: number;
  license_code: string;
  status: string;
  created_at?: string;
}

const CATEGORIES = [
  'All',
  'Digital Song',
  'Album',
  'Exclusive Release',
  'Beat Pack',
  'Instrumental',
  'Sound Pack',
  'Stems',
  'Merch',
  'Digital Collectible',
  'Membership',
  'Custom Production',
  'Video LUT',
];

export const MarketplaceWorkspace: React.FC = () => {
  const { user, refreshAll, notify } = useStudio();
  const [items, setItems] = useState<MarketplaceItemRecord[]>([]);
  const [orders, setOrders] = useState<MarketplaceOrderRecord[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [purchasingId, setPurchasingId] = useState<string | null>(null);

  // Shopify integration toggle
  const [shopifyEnabled, setShopifyEnabled] = useState<boolean>(
    () => localStorage.getItem('mx13_shopify_enabled') === 'true'
  );
  const [shopifyDomain, setShopifyDomain] = useState<string>(
    () => localStorage.getItem('mx13_shopify_domain') || 'mx13-merch-store.myshopify.com'
  );

  // Publish new listing form
  const [showCreate, setShowCreate] = useState<boolean>(false);
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<string>('Beat Pack');
  const [description, setDescription] = useState<string>('');
  const [priceCredits, setPriceCredits] = useState<string>('50');
  const [priceCad, setPriceCad] = useState<string>('19.00');
  const [licenseTerms, setLicenseTerms] = useState<string>('Royalty-Free Commercial');
  const [creating, setCreating] = useState<boolean>(false);

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ items: MarketplaceItemRecord[]; orders: MarketplaceOrderRecord[] }>(
        '/api/v1/business/marketplace'
      );
      setItems(res.items || []);
      setOrders(res.orders || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load marketplace');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMarketplace();
  }, [loadMarketplace]);

  const filteredItems = useMemo(() => {
    if (selectedCategory === 'All') return items;
    return items.filter((it) => it.category.toLowerCase() === selectedCategory.toLowerCase());
  }, [items, selectedCategory]);

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter a product title.', 'warning');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/v1/business/marketplace', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          price_credits: Number(priceCredits) || 0,
          price_cad: Number(priceCad) || 0,
          license_terms: licenseTerms.trim() || 'Royalty-Free Commercial',
        }),
      });
      setTitle('');
      setDescription('');
      setShowCreate(false);
      notify('Listed item on Direct-to-Fan Marketplace', 'success');
      await loadMarketplace();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not publish listing', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handlePurchase = async (item: MarketplaceItemRecord) => {
    setPurchasingId(item.id);
    try {
      const res = await apiRequest<{ order: MarketplaceOrderRecord; credits_remaining: number }>(
        `/api/v1/business/marketplace/${item.id}/purchase`,
        { method: 'POST' }
      );
      notify(`Purchased "${item.title}" — License ${res.order.license_code}`, 'success');
      await Promise.all([loadMarketplace(), refreshAll()]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Purchase failed', 'error');
    } finally {
      setPurchasingId(null);
    }
  };

  const downloadReceipt = (order: MarketplaceOrderRecord) => {
    const item = items.find((i) => i.id === order.item_id);
    const receipt = {
      platform: 'MX13 Music Studios — Direct-to-Fan Marketplace',
      checkout_mode: 'SANDBOX_CREDITS',
      order_id: order.id,
      license_code: order.license_code,
      item_title: item?.title || order.item_id,
      category: item?.category || 'Digital Product',
      license_terms: item?.license_terms || 'Standard Commercial',
      credits_spent: order.credits_spent,
      buyer: user?.email || 'creator@mx13studios.com',
      issued_at: order.created_at || new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${order.license_code}_receipt.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Downloaded license receipt ${order.license_code}`, 'success');
  };

  const toggleShopify = () => {
    const next = !shopifyEnabled;
    setShopifyEnabled(next);
    localStorage.setItem('mx13_shopify_enabled', String(next));
    localStorage.setItem('mx13_shopify_domain', shopifyDomain);
    notify(
      next
        ? `Shopify storefront bridge toggled ON for ${shopifyDomain} (configure Storefront API key in Settings for live sync)`
        : 'Shopify storefront bridge paused',
      'info'
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-amber-400">
            <ShoppingBag className="h-4 w-4" />
            Workspace 22 · Direct-to-Fan Marketplace
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Creator Storefront, Beats, Merch &amp; Licenses</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Sell digital songs, albums, exclusive drops, beats, stems, sound packs, merch, memberships, and custom studio services directly to fans.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            {showCreate ? 'Close Listing Form' : 'List New Product'}
          </button>
          <button onClick={() => void loadMarketplace()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* Shopify Integration Strip */}
      <div className="mx-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Store className={`h-5 w-5 ${shopifyEnabled ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`} />
          <div className="text-xs">
            <div className="font-semibold flex items-center gap-2">
              Shopify Merch &amp; Physical Fulfillment Bridge
              <span
                className={`font-mono-tech text-[10px] rounded-full px-2 py-0.5 border ${
                  shopifyEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {shopifyEnabled ? 'ENABLED (SANDBOX)' : 'OFF'}
              </span>
            </div>
            <div className="text-[var(--text-secondary)] mt-0.5">
              Sync physical vinyl, apparel, and tour bundles alongside digital MX13 downloads.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={shopifyDomain}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setShopifyDomain(e.target.value)}
            className="mx-input text-xs font-mono-tech w-60"
            placeholder="your-store.myshopify.com"
          />
          <button onClick={toggleShopify} className="mx-btn-ghost text-xs whitespace-nowrap">
            {shopifyEnabled ? 'Disable Shopify' : 'Enable Shopify'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Create Listing Form */}
      {showCreate && (
        <form onSubmit={handleCreateItem} className="mx-panel rounded-2xl p-5 space-y-3 border-cyan-400/40">
          <h2 className="font-display text-sm font-bold text-cyan-300">Publish New Direct-to-Fan Listing</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={title}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
              placeholder="Listing Title *"
              className="mx-input text-xs sm:col-span-2"
            />
            <select
              value={category}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setCategory(e.target.value)}
              className="mx-input text-xs"
            >
              {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              value={licenseTerms}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLicenseTerms(e.target.value)}
              placeholder="License Terms"
              className="mx-input text-xs"
            />
            <input
              type="number"
              min={0}
              value={priceCredits}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPriceCredits(e.target.value)}
              placeholder="Price (Credits)"
              className="mx-input text-xs font-mono-tech"
            />
            <input
              type="number"
              min={0}
              step="0.01"
              value={priceCad}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPriceCad(e.target.value)}
              placeholder="Price (CAD)"
              className="mx-input text-xs font-mono-tech"
            />
            <input
              value={description}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDescription(e.target.value)}
              placeholder="What's included (WAVs, stems, merch specs, membership perks)..."
              className="mx-input text-xs sm:col-span-2"
            />
          </div>
          <button type="submit" disabled={creating} className="mx-btn-gold text-xs">
            {creating ? 'Publishing...' : 'Publish to Marketplace'}
          </button>
        </form>
      )}

      {/* Category Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer transition ${
              selectedCategory === cat
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'mx-elevated text-[var(--text-secondary)] hover:border-cyan-400/40'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Storefront Catalog Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredItems.map((it) => (
          <div key={it.id} className="mx-panel rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] rounded-full bg-purple-500/15 border border-purple-400/35 px-2.5 py-0.5 text-purple-300 inline-flex items-center gap-1">
                  <Tag className="h-3 w-3" /> {it.category}
                </span>
                <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                  {it.sales_count} sold
                </span>
              </div>
              <h3 className="font-display text-base font-bold">{it.title}</h3>
              <div className="text-[11px] text-cyan-400">by {it.seller_name}</div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{it.description}</p>
            </div>

            <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">{it.license_terms}</span>
                <div className="text-right font-mono-tech">
                  <div className="text-amber-400 font-bold">{it.price_credits} cr</div>
                  <div className="text-[10px] text-[var(--text-muted)]">CAD ${it.price_cad.toFixed(2)}</div>
                </div>
              </div>
              <button
                onClick={() => void handlePurchase(it)}
                disabled={purchasingId === it.id}
                className="mx-btn-primary w-full inline-flex items-center justify-center gap-1.5 text-xs"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                {purchasingId === it.id ? 'Processing Checkout...' : `Sandbox Checkout (${it.price_credits} cr)`}
              </button>
            </div>
          </div>
        ))}
        {filteredItems.length === 0 && (
          <div className="md:col-span-2 lg:col-span-3 mx-panel rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
            No items in &ldquo;{selectedCategory}&rdquo; yet. Click &ldquo;List New Product&rdquo; to publish one.
          </div>
        )}
      </div>

      {/* Purchase History & Downloadable Receipts */}
      <div className="mx-panel rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold flex items-center gap-2">
          <Receipt className="h-4 w-4 text-emerald-400" />
          Customer Purchase History &amp; License Receipts ({orders.length})
        </h2>
        {orders.length === 0 ? (
          <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
            No marketplace purchases yet. Complete a sandbox checkout above to generate a verifiable license receipt.
          </div>
        ) : (
          <div className="space-y-2">
            {orders.map((ord) => {
              const item = items.find((i) => i.id === ord.item_id);
              return (
                <div key={ord.id} className="mx-elevated rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      {item?.title || `Item ${ord.item_id.slice(0, 8)}`}
                    </div>
                    <div className="font-mono-tech text-[11px] text-cyan-300 mt-0.5">
                      License: {ord.license_code} · Spent: {ord.credits_spent} cr · Status: {ord.status}
                    </div>
                  </div>
                  <button
                    onClick={() => downloadReceipt(ord)}
                    className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5 text-amber-400" /> Download Receipt (.json)
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
