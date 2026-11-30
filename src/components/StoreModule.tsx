import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Maximize2,
  Minus,
  Package,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { OFFICIAL_QR_PAYMENT, getUpgradeToPremiumStatus } from '../data/compensationPlan';
import { createOrder } from '../services/firestoreService';
import type {
  CartItem,
  Order,
  Partner,
  PaymentMethod,
  Product,
} from '../types/vivenext';

interface StoreModuleProps {
  currentPartner: Partner;
  products: Product[];
  orders: Order[];
  cart: CartItem[];
  onAddToCart: (product: Product) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onClearCart: () => void;
  isAdminView?: boolean;
  onOpenAdminProductUpload?: () => void;
}

async function compressReceiptImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen del comprobante.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        const maxSide = 760;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen en el navegador.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 135000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        }
        if (dataUrl.length > 145000) {
          reject(new Error('La imagen es demasiado pesada. Sube una captura más liviana.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const StoreModule: React.FC<StoreModuleProps> = ({
  currentPartner,
  products,
  orders,
  cart,
  onAddToCart,
  onUpdateQty,
  onRemoveFromCart,
  onClearCart,
  isAdminView = false,
  onOpenAdminProductUpload,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [isFirstPurchase, setIsFirstPurchase] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('qr');
  const [paymentReference, setPaymentReference] = useState('');
  const [confirmedPaidBs, setConfirmedPaidBs] = useState('');
  const [receiptNote, setReceiptNote] = useState('');
  const [receiptImageUrl, setReceiptImageUrl] = useState('');
  const [qrVerifiedConfirmed, setQrVerifiedConfirmed] = useState(false);
  const [showQrZoom, setShowQrZoom] = useState(false);
  const [copiedGlosa, setCopiedGlosa] = useState('');
  const [zoomProduct, setZoomProduct] = useState<Product | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderConfirmation, setOrderConfirmation] = useState<string>('');
  const [checkoutError, setCheckoutError] = useState('');

  const isQrExpired = useMemo(
    () => new Date(OFFICIAL_QR_PAYMENT.expiresAtIso).getTime() < Date.now(),
    []
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['Todas']);
    products.forEach((p) => {
      if (p.active) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (categoryFilter !== 'Todas' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    });
  }, [products, categoryFilter, searchTerm]);

  const myOrders = useMemo(
    () => orders.filter((o) => o.buyerUid === currentPartner.ownerUid || o.partnerId === currentPartner.id),
    [orders, currentPartner]
  );

  const isConsumerTier = currentPartner.packageTier === 'base';
  const upgradeStatus = useMemo(
    () => getUpgradeToPremiumStatus(currentPartner.packageTier, currentPartner.joinedAt),
    [currentPartner.packageTier, currentPartner.joinedAt]
  );
  const hasPriorPurchase =
    currentPartner.personalPv > 0 || myOrders.some((o) => o.paymentStatus !== 'rechazado');
  const usesWholesalePricing = !isConsumerTier || hasPriorPurchase;
  const effectiveFirstPurchaseSurcharge = usesWholesalePricing && isFirstPurchase;

  const cartSummary = useMemo(() => {
    const subtotalBs = cart.reduce((s, item) => {
      const unitPrice = usesWholesalePricing ? item.product.wholesalePriceBs : item.product.retailPriceBs;
      return s + unitPrice * item.quantity;
    }, 0);
    const surchargeBs = effectiveFirstPurchaseSurcharge
      ? cart.reduce((s, item) => s + item.product.firstPurchaseSurchargeBs * item.quantity, 0)
      : 0;
    const totalBs = subtotalBs + surchargeBs;
    const totalPv = cart.reduce((s, item) => s + item.product.pv * item.quantity, 0);
    const totalCv = cart.reduce((s, item) => s + item.product.cv * item.quantity, 0);
    const retailPotentialBs = cart.reduce((s, item) => s + item.product.retailPriceBs * item.quantity, 0);
    return {
      subtotalBs,
      surchargeBs,
      totalBs,
      totalPv,
      totalCv,
      directMarginBs: usesWholesalePricing ? Math.max(0, retailPotentialBs - subtotalBs) : 0,
    };
  }, [cart, usesWholesalePricing, effectiveFirstPurchaseSurcharge]);

  const suggestedGlosa = `VN-${currentPartner.referralCode}-${cartSummary.totalBs}`;

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedGlosa(label);
      setTimeout(() => setCopiedGlosa(''), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCheckoutError('');
    try {
      const compressed = await compressReceiptImage(file);
      setReceiptImageUrl(compressed);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'No se pudo adjuntar la captura.');
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    setCheckoutError('');

    const cleanRef = paymentReference.trim().toUpperCase();
    if (cleanRef.length < 6 || !/^[A-Z0-9._\-\/]+$/.test(cleanRef)) {
      setCheckoutError(
        'Ingresa el número real de comprobante o transacción (mínimo 6 caracteres alfanuméricos, sin espacios).'
      );
      return;
    }

    const paidNum = Number(confirmedPaidBs);
    if (!Number.isFinite(paidNum) || Math.abs(paidNum - cartSummary.totalBs) > 0.01) {
      setCheckoutError(
        `El monto pagado debe coincidir exactamente con ${cartSummary.totalBs.toLocaleString('es-BO', { minimumFractionDigits: 2 })} Bs.`
      );
      return;
    }

    if (paymentMethod === 'qr' && isQrExpired) {
      setCheckoutError('El QR oficial venció. Usa Transferencia o solicita actualización al Administrador.');
      return;
    }

    if ((paymentMethod === 'qr' || paymentMethod === 'transferencia') && !qrVerifiedConfirmed) {
      setCheckoutError(
        `Confirma la casilla de verificación indicando que depositaste a ${OFFICIAL_QR_PAYMENT.accountHolder} (${OFFICIAL_QR_PAYMENT.bankName} ${OFFICIAL_QR_PAYMENT.accountNumber}).`
      );
      return;
    }

    const localDuplicate = orders.some(
      (o) => o.paymentStatus !== 'rechazado' && o.paymentReference.trim().toUpperCase() === cleanRef
    );
    if (localDuplicate) {
      setCheckoutError(
        `El número de comprobante "${cleanRef}" ya está registrado en un pedido previo. No se permiten comprobantes duplicados.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const orderNumber = await createOrder({
        buyerUid: currentPartner.ownerUid,
        partnerId: currentPartner.id,
        partnerName: currentPartner.fullName,
        sponsorId: currentPartner.sponsorId,
        isFirstPurchase: effectiveFirstPurchaseSurcharge,
        items: cart.map((c) => ({
          productId: c.product.id,
          sku: c.product.sku,
          name: c.product.name,
          quantity: c.quantity,
          unitWholesaleBs: usesWholesalePricing ? c.product.wholesalePriceBs : c.product.retailPriceBs,
          unitRetailBs: c.product.retailPriceBs,
          unitSurchargeBs: effectiveFirstPurchaseSurcharge ? c.product.firstPurchaseSurchargeBs : 0,
          unitPv: c.product.pv,
          unitCv: c.product.cv,
          isPackage: c.product.isPackage,
          packageTier: c.product.packageTier,
        })),
        subtotalBs: cartSummary.subtotalBs,
        surchargeBs: cartSummary.surchargeBs,
        totalBs: cartSummary.totalBs,
        totalPv: cartSummary.totalPv,
        totalCv: cartSummary.totalCv,
        paymentMethod,
        paymentReference: cleanRef,
        paidAmountBs: paidNum,
        ...(receiptImageUrl ? { receiptImageUrl } : {}),
        receiptNote:
          receiptNote.trim() ||
          `${paymentMethod === 'qr' ? `QR ${OFFICIAL_QR_PAYMENT.bankName} ${OFFICIAL_QR_PAYMENT.accountNumber}` : paymentMethod.toUpperCase()} · Glosa ${suggestedGlosa}`,
        paymentStatus: 'pendiente',
        validatedBy: '',
      });
      onClearCart();
      setShowCheckout(false);
      setPaymentReference('');
      setConfirmedPaidBs('');
      setReceiptNote('');
      setReceiptImageUrl('');
      setQrVerifiedConfirmed(false);
      setOrderConfirmation(
        `Pedido ${orderNumber} registrado con comprobante ${cleanRef} en estado Pendiente de Verificación. Una vez validado por Administración, se acreditarán ${cartSummary.totalPv} PV y ${cartSummary.totalCv} CV.`
      );
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Error al registrar el pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Marketplace de Productos Vive Next</h1>
          <p className="text-sm text-slate-500">
            {usesWholesalePricing
              ? 'Precio Mayorista de Afiliado · Pago en Efectivo, QR Simple o Transferencia.'
              : 'Paquete Distribuidor (75 PV · 56.25 CV): 1ª compra a Precio Público (PVP); precio mayorista desde tu 2ª compra.'}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {isAdminView && onOpenAdminProductUpload && (
            <button
              type="button"
              onClick={onOpenAdminProductUpload}
              className="px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-semibold rounded-lg hover:bg-[#73181D] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Subir / Gestionar Productos
            </button>
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar producto o SKU..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-white w-56 focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
        </div>
      </div>

      {isConsumerTier && !isAdminView && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
          {hasPriorPurchase
            ? 'Paquete Distribuidor (75 PV · 56.25 CV): Precio mayorista habilitado desde tu 2ª compra (sin beneficio a ningún bono).'
            : 'Paquete Distribuidor (75 PV · 56.25 CV): Tu primera compra aplica a precio público (PVP). A partir de tu segunda compra accederás automáticamente al precio mayorista, sin beneficio a bonos.'}
        </div>
      )}

      {upgradeStatus.requiresUpgrade && !isAdminView && (
        <div
          className={`p-3.5 rounded-xl border text-xs ${
            upgradeStatus.isWithinWindow
              ? 'bg-slate-50 border-slate-200 text-slate-700'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {upgradeStatus.isWithinWindow ? (
            <>
              <strong>Ascenso a Emprendedor Premium (300 PV):</strong> Como{' '}
              {currentPartner.packageTier === 'base' ? 'Paquete Distribuidor' : 'Emprendedor'}, tienes un plazo de{' '}
              <strong>6 meses</strong> desde tu registro para ascender a Emprendedor Premium
              {upgradeStatus.deadlineDate
                ? ` (hasta el ${upgradeStatus.deadlineDate.toLocaleDateString('es-BO')} · ${upgradeStatus.daysRemaining} días restantes).`
                : '.'}
            </>
          ) : (
            <>
              <strong>Plazo de ascenso vencido:</strong> El periodo de 6 meses para ascender a Emprendedor Premium
              {upgradeStatus.deadlineDate ? ` finalizó el ${upgradeStatus.deadlineDate.toLocaleDateString('es-BO')}.` : ' ha finalizado.'}
            </>
          )}
        </div>
      )}

      {orderConfirmation && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
            <span>{orderConfirmation}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderConfirmation('')}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Category Segmented Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              categoryFilter === cat
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Main Split: Catalog Grid (Left) + Cart Summary (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              {products.filter((p) => p.active).length === 0
                ? 'Aún no hay productos publicados en el Marketplace. Cuando el Administrador suba productos aparecerán aquí.'
                : 'No hay productos que coincidan con tu búsqueda.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProducts.map((product) => (
            <div
              key={product.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
            >
              <div>
                <button
                  type="button"
                  onClick={() => setZoomProduct(product)}
                  className="w-full aspect-[4/3] bg-white border-b border-slate-100 overflow-hidden relative flex items-center justify-center p-2 group cursor-zoom-in"
                  title="Ver foto en alta resolución"
                >
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span className="absolute bottom-2 right-2 p-1.5 rounded-md bg-white/90 border border-slate-200 text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shadow-sm">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>
                </button>
                <div className="p-4">
                  <div className="text-[11px] font-medium text-slate-500">
                    {product.category} · <span className="font-mono-num">{product.sku}</span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 mt-1">{product.name}</h3>
                  <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">{product.description}</p>
                </div>
              </div>

              <div className="p-4 pt-0 space-y-3">
                <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between">
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {usesWholesalePricing ? 'Mayorista' : 'Precio 1ª Compra (PVP)'}
                    </div>
                    <div className="text-base font-bold text-slate-900 font-mono-num">
                      {(usesWholesalePricing ? product.wholesalePriceBs : product.retailPriceBs).toLocaleString('es-BO')} Bs
                    </div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="text-[11px] text-slate-500">
                      {usesWholesalePricing
                        ? `PVP: ${product.retailPriceBs.toLocaleString('es-BO')} Bs`
                        : `2ª+ compra: ${product.wholesalePriceBs.toLocaleString('es-BO')} Bs`}
                    </div>
                    <div className="text-xs font-semibold text-[#15803D]">
                      {product.pv} PV · {product.cv} CV
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onAddToCart(product)}
                  disabled={
                    product.stock <= 0 ||
                    (product.isPackage && product.packageTier === 'elite' && !upgradeStatus.isWithinWindow)
                  }
                  className="w-full py-2 px-3 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-[#8B1E24] transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {product.stock <= 0
                    ? 'Sin Stock'
                    : product.isPackage && product.packageTier === 'elite' && !upgradeStatus.isWithinWindow
                    ? 'Plazo 6 meses vencido'
                    : 'Agregar al Carrito'}
                </button>
              </div>
            </div>
              ))}
            </div>
          )}
        </div>

        {/* Cart Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4 lg:sticky lg:top-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
              <h2 className="text-base font-semibold text-slate-900">Carrito de Compra</h2>
            </div>
            <span className="text-xs font-mono-num text-slate-500">
              {cart.reduce((s, c) => s + c.quantity, 0)} ítems
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Agrega productos o paquetes del catálogo para generar un pedido con PV/CV.
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {cart.map((item) => {
                  const unitPrice = usesWholesalePricing
                    ? item.product.wholesalePriceBs
                    : item.product.retailPriceBs;
                  return (
                  <div key={item.product.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {item.product.name}
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-500">
                        {unitPrice} Bs · {item.product.pv} PV
                      </div>
                      <div className="mt-1.5 inline-flex items-center gap-1 border border-slate-200 rounded-md">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.product.id, -1)}
                          className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          aria-label="Disminuir cantidad"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2 text-xs font-mono-num">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.product.id, 1)}
                          className="p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          aria-label="Aumentar cantidad"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono-num font-semibold text-slate-900">
                        {(unitPrice * item.quantity).toLocaleString('es-BO')} Bs
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveFromCart(item.product.id)}
                        className="mt-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Eliminar producto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>

              {usesWholesalePricing && (
                <label className="flex items-center gap-2 text-xs text-slate-700 pt-2 border-t border-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFirstPurchase}
                    onChange={(e) => setIsFirstPurchase(e.target.checked)}
                    className="accent-[#8B1E24]"
                  />
                  <span>Aplica recargo 1ª compra de paquete (+30% Fondo Inicio)</span>
                </label>
              )}

              <div className="space-y-1.5 pt-2 border-t border-slate-100 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>{usesWholesalePricing ? 'Subtotal Mayorista' : 'Subtotal 1ª Compra (PVP)'}</span>
                  <span className="font-mono-num">{cartSummary.subtotalBs.toLocaleString('es-BO')} Bs</span>
                </div>
                {cartSummary.surchargeBs > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Recargo Paquete (+30%)</span>
                    <span className="font-mono-num">{cartSummary.surchargeBs.toLocaleString('es-BO')} Bs</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                  <span>Total a Pagar</span>
                  <span className="font-mono-num">{cartSummary.totalBs.toLocaleString('es-BO')} Bs</span>
                </div>
                <div className="flex justify-between text-[#15803D] font-medium">
                  <span>Volumen Generado</span>
                  <span className="font-mono-num">
                    {cartSummary.totalPv} PV / {cartSummary.totalCv} CV
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Margen Venta Directa (50%)</span>
                  <span className="font-mono-num">+{cartSummary.directMarginBs.toLocaleString('es-BO')} Bs</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setConfirmedPaidBs(String(cartSummary.totalBs));
                  setCheckoutError('');
                  setQrVerifiedConfirmed(false);
                  setShowCheckout(true);
                }}
                className="w-full py-2.5 bg-[#8B1E24] text-white text-xs font-semibold rounded-lg hover:bg-[#73181D] transition-colors cursor-pointer"
              >
                Registrar Pago y Confirmar Pedido
              </button>
            </>
          )}
        </div>
      </div>

      {/* Historial de Pedidos */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <Package className="w-4 h-4 text-[#8B1E24]" />
          <h2 className="text-base font-semibold text-slate-900">Mis Pedidos y Comprobantes</h2>
        </div>
        {myOrders.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            No tienes pedidos registrados todavía.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-3">Pedido</th>
                  <th className="py-2.5 px-3">Socio</th>
                  <th className="py-2.5 px-3">Método / Comprobante</th>
                  <th className="py-2.5 px-3 text-right">PV / CV</th>
                  <th className="py-2.5 px-3 text-right">Total Bs</th>
                  <th className="py-2.5 px-3 text-right">Validación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {myOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-900">
                      <div>{o.orderNumber}</div>
                      {o.verificationCode && (
                        <div className="text-[10px] font-normal text-slate-400">{o.verificationCode}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{o.partnerName}</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      <span className="uppercase font-medium">{o.paymentMethod}</span> · {o.paymentReference}
                      {o.receiptImageUrl && (
                        <span className="ml-1.5 text-[10px] text-[#15803D] font-medium">· Captura adjunta</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                      {o.totalPv} PV / {o.totalCv} CV
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900">
                      {o.totalBs.toLocaleString('es-BO')} Bs
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium">
                      <span
                        className={
                          o.paymentStatus === 'validado'
                            ? 'text-[#15803D]'
                            : o.paymentStatus === 'pendiente'
                            ? 'text-[#B45309]'
                            : 'text-red-600'
                        }
                      >
                        {o.paymentStatus.toUpperCase()}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Checkout Efectivo / QR Banco Ganadero Verificado */}
      {showCheckout && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[#8B1E24]" />
                <h3 className="text-lg font-bold text-slate-900">Pago Seguro y Verificación de Comprobante</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckout(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCheckoutSubmit} className="space-y-4">
              <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg">
                {(['qr', 'efectivo', 'transferencia'] as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      paymentMethod === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {m === 'qr' ? 'QR Banco Ganadero' : m === 'efectivo' ? 'Efectivo' : 'Transferencia'}
                  </button>
                ))}
              </div>

              {(paymentMethod === 'qr' || paymentMethod === 'transferencia') && (
                <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3">
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {paymentMethod === 'qr' && (
                      <div
                        className="relative shrink-0 bg-white p-1.5 rounded-xl border border-emerald-200 shadow-sm select-none"
                        onContextMenu={(e) => e.preventDefault()}
                      >
                        <img
                          src={OFFICIAL_QR_PAYMENT.imageUrl}
                          alt="QR Oficial Banco Ganadero - Vargas Saavedra Cristian"
                          draggable={false}
                          className="w-40 h-auto rounded-lg object-contain pointer-events-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowQrZoom(true)}
                          className="mt-1.5 w-full py-1 px-2 text-[11px] font-semibold text-emerald-900 bg-emerald-100 hover:bg-emerald-200 rounded flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Ampliar QR</span>
                        </button>
                      </div>
                    )}

                    <div className="text-xs text-slate-700 space-y-1.5 flex-1 w-full">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                        <ShieldCheck className="w-4 h-4 text-[#15803D]" />
                        <span>Cuenta Oficial Verificada · {OFFICIAL_QR_PAYMENT.bankName}</span>
                      </div>
                      <div className="bg-white border border-emerald-200/80 rounded-lg p-2.5 space-y-1">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Titular:</span>
                          <strong className="text-slate-900 text-right">{OFFICIAL_QR_PAYMENT.accountHolder}</strong>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-slate-500">Cuenta de abono:</span>
                          <span className="inline-flex items-center gap-1.5 font-mono-num font-bold text-slate-900">
                            {OFFICIAL_QR_PAYMENT.accountNumber}
                            <button
                              type="button"
                              onClick={() => handleCopyText(OFFICIAL_QR_PAYMENT.accountNumber, 'cuenta')}
                              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                              title="Copiar cuenta"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Vigencia QR:</span>
                          <span className={isQrExpired ? 'text-red-600 font-semibold' : 'text-slate-700'}>
                            {isQrExpired ? 'VENCIDO' : `Vence ${OFFICIAL_QR_PAYMENT.expiresLabel}`}
                          </span>
                        </div>
                      </div>

                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-900 space-y-1">
                        <div>
                          <strong>Importante (QR monto abierto Bs 0.00):</strong> Ingresa en tu app bancaria el monto exacto de{' '}
                          <strong className="font-mono-num">
                            {cartSummary.totalBs.toLocaleString('es-BO', { minimumFractionDigits: 2 })} Bs
                          </strong>.
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span>
                            Glosa sugerida: <strong className="font-mono-num">{suggestedGlosa}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyText(suggestedGlosa, 'glosa')}
                            className="px-2 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded font-medium cursor-pointer"
                          >
                            {copiedGlosa === 'glosa' ? 'Copiado' : 'Copiar'}
                          </button>
                        </div>
                      </div>
                      {copiedGlosa === 'cuenta' && (
                        <div className="text-[11px] text-[#15803D] font-medium">Cuenta copiada al portapapeles.</div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº de Comprobante / Transacción Bancaria *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder={
                      paymentMethod === 'qr'
                        ? 'Ej. BG-8849201'
                        : paymentMethod === 'efectivo'
                        ? 'Ej. RECIBO-SCZ-0112'
                        : 'Ej. ACH-BG-449120'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Monto Exacto Pagado (Bs) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0.01}
                    required
                    value={confirmedPaidBs}
                    onChange={(e) => setConfirmedPaidBs(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Captura del Comprobante de Pago (Recomendado para verificación rápida)
                </label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{receiptImageUrl ? 'Cambiar Captura' : 'Subir Foto / Captura'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleReceiptFileChange}
                      className="hidden"
                    />
                  </label>
                  {receiptImageUrl && (
                    <div className="flex items-center gap-2">
                      <img
                        src={receiptImageUrl}
                        alt="Vista previa comprobante"
                        className="w-10 h-10 object-cover rounded border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => setReceiptImageUrl('')}
                        className="text-[11px] text-red-600 hover:underline cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nota de Comprobante / Sucursal
                </label>
                <input
                  type="text"
                  value={receiptNote}
                  onChange={(e) => setReceiptNote(e.target.value)}
                  placeholder="Ej. Pagado desde Banco Ganadero / App móvil"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {(paymentMethod === 'qr' || paymentMethod === 'transferencia') && (
                <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qrVerifiedConfirmed}
                    onChange={(e) => setQrVerifiedConfirmed(e.target.checked)}
                    className="mt-0.5 accent-[#8B1E24]"
                  />
                  <span>
                    Verifico que el pago fue realizado a <strong>{OFFICIAL_QR_PAYMENT.accountHolder}</strong> (
                    <strong>{OFFICIAL_QR_PAYMENT.bankName} · {OFFICIAL_QR_PAYMENT.accountNumber}</strong>) por el monto exacto de{' '}
                    <strong className="font-mono-num">{cartSummary.totalBs.toLocaleString('es-BO')} Bs</strong> y que el número de comprobante es único y auténtico.
                  </span>
                </label>
              )}

              {checkoutError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{checkoutError}</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <div className="text-xs text-slate-600">
                  Total:{' '}
                  <strong className="text-base font-bold text-slate-900 font-mono-num">
                    {cartSummary.totalBs.toLocaleString('es-BO')} Bs
                  </strong>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCheckout(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#8B1E24] rounded-lg hover:bg-[#73181D] disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Verificando y Enviando...' : 'Enviar para Verificación'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ampliar QR Oficial */}
      {showQrZoom && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowQrZoom(false)}
        >
          <div
            className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-3 text-center select-none"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
              <span className="inline-flex items-center gap-1.5 text-[#15803D]">
                <QrCode className="w-4 h-4" />
                QR Oficial · {OFFICIAL_QR_PAYMENT.bankName}
              </span>
              <button
                type="button"
                onClick={() => setShowQrZoom(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={OFFICIAL_QR_PAYMENT.imageUrl}
              alt="QR Oficial Banco Ganadero"
              draggable={false}
              className="w-full h-auto rounded-xl border border-slate-200 pointer-events-none"
            />
            <div className="text-xs text-slate-600">
              <div><strong>{OFFICIAL_QR_PAYMENT.accountHolder}</strong> · {OFFICIAL_QR_PAYMENT.accountNumber}</div>
              <div className="mt-1 font-mono-num font-bold text-slate-900">
                Monto a transferir: {cartSummary.totalBs.toLocaleString('es-BO', { minimumFractionDigits: 2 })} Bs
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Vista Nítida / Ampliada de Producto */}
      {zoomProduct && (
        <div
          className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setZoomProduct(null)}
        >
          <div
            className="bg-white rounded-2xl p-5 max-w-lg w-full space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-medium text-slate-500">
                  {zoomProduct.category} · <span className="font-mono-num">{zoomProduct.sku}</span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{zoomProduct.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setZoomProduct(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-center max-h-[65vh] overflow-hidden">
              <img
                src={zoomProduct.imageUrl}
                alt={zoomProduct.name}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[60vh] object-contain"
              />
            </div>
            <p className="text-xs text-slate-600">{zoomProduct.description}</p>
          </div>
        </div>
      )}
    </div>
  );
};
