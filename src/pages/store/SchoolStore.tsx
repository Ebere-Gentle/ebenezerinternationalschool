import React, { useCallback, useEffect, useState } from 'react';
import { Package, RefreshCw, Search, ShoppingBag } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../config/supabase/client';
import StoreManagement from './StoreManagement';
import StudentStore from '../student/StudentStore';

type StoreProduct = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  unit_label: string;
  stock_on_hand: number;
  stock_reserved: number;
  track_inventory: boolean;
  category?: { name: string } | null;
  prices?: { price: number; is_available: boolean; class?: { name: string } | null }[];
};

const money = (value: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value || 0);

const ReadOnlyStoreCatalogue: React.FC = () => {
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('store_products')
        .select('id,name,description,image_url,unit_label,stock_on_hand,stock_reserved,track_inventory,category:store_categories(name),prices:store_product_class_prices(price,is_available,class:classes(name))')
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      setProducts((data || []) as unknown as StoreProduct[]);
    } catch (error: any) {
      console.error('School Store catalogue error:', error);
      toast.error(error.message || 'Unable to load the School Store');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const visibleProducts = products.filter((product) =>
    product.name.toLowerCase().includes(search.toLowerCase()) ||
    (product.description || '').toLowerCase().includes(search.toLowerCase()) ||
    (product.category?.name || '').toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return <div className="min-h-[50vh] grid place-items-center"><RefreshCw className="animate-spin text-indigo-600" size={28} /></div>;
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="rounded-3xl bg-gradient-to-r from-indigo-700 via-blue-700 to-cyan-600 p-6 md:p-8 text-white shadow-lg">
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-100">Ebenezer International School</p>
        <h1 className="mt-2 text-3xl font-black">School Store</h1>
        <p className="mt-2 max-w-2xl text-indigo-100">Browse approved school uniforms, books, stationery and other store items. Prices may vary by class. Ordering and order collection are handled through the appropriate school accounts.</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search school items..." className="w-full rounded-xl border bg-white py-3 pl-10 pr-4 outline-none focus:ring-2 focus:ring-indigo-200" />
        </div>
        <button onClick={() => void loadProducts()} className="rounded-xl border bg-white px-4 py-3 text-gray-600"><RefreshCw size={17} /></button>
      </div>

      {visibleProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-gray-500">
          <ShoppingBag className="mx-auto mb-3 text-indigo-300" size={40} />
          <p className="font-semibold">{products.length ? 'No matching store items.' : 'No store items are currently available.'}</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleProducts.map((product) => {
            const prices = (product.prices || []).filter((price) => price.is_available);
            const available = product.track_inventory
              ? Math.max(0, product.stock_on_hand - product.stock_reserved)
              : null;
            return (
              <article key={product.id} className="flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm">
                <div className="h-44 bg-slate-100">
                  {product.image_url ? <img src={product.image_url} alt={product.name} className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-indigo-200"><Package size={52} /></div>}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <p className="text-xs font-bold uppercase text-indigo-600">{product.category?.name || 'School item'}</p>
                  <h2 className="mt-1 font-bold text-gray-900">{product.name}</h2>
                  <p className="mt-1 flex-1 text-sm text-gray-500">{product.description || 'Approved school store item.'}</p>
                  <div className="mt-4 border-t pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Class pricing</p>
                    {prices.length ? (
                      <div className="mt-2 space-y-1">
                        {prices.map((price, index) => (
                          <div key={index} className="flex justify-between gap-3 text-sm">
                            <span className="text-gray-600">{price.class?.name || 'Class'}</span>
                            <strong className="text-gray-900">{money(Number(price.price))}</strong>
                          </div>
                        ))}
                      </div>
                    ) : <p className="mt-2 text-sm text-gray-400">Pricing not published.</p>}
                    <p className="mt-3 text-xs text-gray-500">{available === null ? 'Available' : available + ' ' + (product.unit_label || 'unit') + '(s) available'}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SchoolStore: React.FC = () => {
  const { user } = useAuth();
  const role = String(user?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

  if (role === 'branch_admin' || role === 'record_keeper') return <StoreManagement />;
  if (role === 'student') return <StudentStore />;
  return <ReadOnlyStoreCatalogue />;
};

export default SchoolStore;
