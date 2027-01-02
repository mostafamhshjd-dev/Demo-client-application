export type RouteId =
  | 'merchant-dashboard'
  | 'shipments-hub'
  | 'create-dispatch-order'
  | 'quick-order'
  | 'bulk-import'
  | 'live-fleet-map'
  | 'merchant-wallet-account'
  | 'shipment-live-tracking'
  | 'merchant-login'
  | 'merchant-register';

export type IntakeType = 'pickup' | 'dropoff';
export type BranchMode = 'single' | 'single_map' | 'multi';
export type PaymentMethod =
  | 'cod'
  | 'prepaid'
  | 'prepaid_customer_shipping'
  | 'prepaid_full';

export interface TrackingStep {
  title: string;
  description: string;
  time: string;
  state: 'completed' | 'active' | 'pending';
  statusId?: number;
}

export type ShipmentMapMode = 'live' | 'locked' | 'none';

export interface MapLocation {
  mode: ShipmentMapMode;
  lat?: number;
  lng?: number;
  label?: string;
  updatedAt?: string;
}

export interface Shipment {
  id: string;
  trackingNumber: string;
  customerName: string;
  customerPhone: string;
  governorate: string;
  area: string;
  neighborhoodId?: string;
  neighborhood?: string;
  fullAddress: string;
  statusId: number;
  statusLabel: string;
  statusKey: 'warehouse' | 'in_transit' | 'delivered' | 'returned' | 'cancelled' | 'other';
  paymentMethod: PaymentMethod;
  shipmentValue: number;
  shippingFee: number;
  totalAmount: number;
  orderAmount?: number;
  totalDueFromCustomer?: number;
  merchantNetAmount?: number;
  shippingPayer?: 'customer' | 'merchant' | 'free';
  collectedAmount?: number;
  currencySymbol?: string;
  createdAt: string;
  etaLabel?: string;
  courierId?: string;
  courierName?: string;
  courierPhone?: string;
  weight?: number;
  pieces?: number;
  contentDescription?: string;
  allowExchange?: boolean;
  allowOpen?: boolean;
  merchantCode?: string;
  merchantName?: string;
  merchantPhone?: string;
  branchName?: string;
  companyName?: string;
  companyLogoUrl?: string;
  notes?: string;
  merchantNotes?: string[];
  timeline: TrackingStep[];
  canCancel: boolean;
  mapLocation?: MapLocation;
  returnStatus?: string;
  returnPendingConfirmation?: boolean;
  returnConfirmed?: boolean;
  returnType?: 'full' | 'partial';
  returnDetails?: string;
  deliveredDetails?: string;
  returnRequestedAt?: string;
  returnConfirmedAt?: string;
  canConfirmReturn?: boolean;
}

export interface DashboardStats {
  total: number;
  inWarehouse: number;
  inTransit: number;
  delivered: number;
  returned: number;
  cancelled: number;
}

export interface DashboardData {
  stats: DashboardStats;
  availableBalance: number;
  pendingBalance: number;
  currencySymbol?: string;
  recentShipments: Shipment[];
  pendingReturns?: Shipment[];
  pendingReturnsCount?: number;
}

export interface ShipmentsListResponse {
  shipments: Shipment[];
  total: number;
  page: number;
  totalPages: number;
  counts?: Partial<DashboardStats>;
  currencySymbol?: string;
}

export interface GovernorateOption {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
}

export interface AreaOption {
  id: string;
  governorateId: string;
  name: string;
  lat?: number;
  lng?: number;
}

export interface NeighborhoodOption {
  id: string;
  governorateId?: string;
  areaId: string;
  name: string;
  nameEn?: string;
  lat?: number;
  lng?: number;
}

export interface ServiceOption {
  id: string;
  name: string;
  description?: string;
  extraFee?: number;
}

export interface MetaResponse {
  governorates: GovernorateOption[];
  areas: AreaOption[];
  neighborhoods?: NeighborhoodOption[];
  neighborhoodsByArea?: Record<string, NeighborhoodOption[]>;
  services: ServiceOption[];
  currencySymbol?: string;
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  dispatchEnabled?: boolean;
}

export interface PriceCalculation {
  shippingFee: number;
  codFee: number;
  totalFee: number;
  netAmount: number;
  totalCod: number;
  found: boolean;
  error?: string;
  currencySymbol?: string;
  neighborhoodId?: string;
}

export interface GeocodeSearchResult {
  label: string;
  lat: number;
  lng: number;
  type?: string;
}

export interface GeocodeSearchResponse {
  results: GeocodeSearchResult[];
  primary: GeocodeSearchResult | null;
  center: { lat: number; lng: number } | null;
}

export interface TrackResponse {
  trackingNumber: string;
  statusId: number;
  statusLabel: string;
  customerName?: string;
  destination?: string;
  courierName?: string;
  courierPhone?: string;
  eta?: string;
  location?: {
    lat: number;
    lng: number;
    label?: string;
    updatedAt?: string;
  } | null;
  mapLocation?: MapLocation;
  timeline: TrackingStep[];
}

export interface FinanceTransaction {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  amount: number;
  type: 'credit' | 'debit' | 'settlement';
}

export interface FinanceResponse {
  availableBalance: number;
  pendingBalance: number;
  totalCollected: number;
  currencySymbol?: string;
  transactions: FinanceTransaction[];
}

export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  date: string;
  status: string;
  totalAmount: number;
  shipmentsCount: number;
  currencySymbol?: string;
}

export interface InvoiceDetail extends InvoiceSummary {
  notes?: string;
  items: {
    trackingNumber: string;
    customerName: string;
    codAmount: number;
    shippingFee: number;
    netAmount: number;
  }[];
}

export interface ClientAppVersionInfo {
  versionCode: number;
  versionName: string;
  apkUrl?: string;
  releaseNotes?: string;
  forceUpdate?: boolean;
}

export interface TenantBranding {
  slug: string;
  name: string;
  appName?: string;
  logoUrl?: string;
  iconUrl?: string;
  apkUrl?: string;
  primaryColor?: string;
  currencySymbol?: string;
  supportPhone?: string;
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  dispatchEnabled?: boolean;
  clientAppVersion?: ClientAppVersionInfo;
}

export interface MerchantProfile {
  storeName: string;
  ownerName: string;
  branchName: string;
  phone: string;
  email?: string;
  code?: string;
  tenantSlug?: string;
  companyName?: string;
  companyLogoUrl?: string;
  currencySymbol?: string;
  availableBalance: number;
  pendingBalance: number;
  monthlyCollected: number;
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  dispatchEnabled?: boolean;
}

export interface BranchOption {
  id: string;
  name: string;
  governorateId?: string;
}

export interface RegistrationMetaResponse {
  governorates: GovernorateOption[];
  areas?: AreaOption[];
  branches: BranchOption[];
  currencySymbol?: string;
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  dispatchEnabled?: boolean;
}

export interface RegistrationPayload {
  tenant_slug: string;
  account_type: 'client';
  full_name: string;
  company_name: string;
  phone: string;
  username: string;
  password: string;
  address: string;
  address_lat?: number;
  address_lng?: number;
  governorate_id?: string;
  requested_branch_id?: string;
  email?: string;
}

export interface RegistrationResult {
  message: string;
  status: string;
}

export interface LiveMapCourier {
  id: string;
  name: string;
  courierPhone?: string;
  lat: number;
  lng: number;
  updatedAt?: string;
  statusId?: number;
  statusLabel?: string;
  shipmentsCount: number;
  trackingNumbers: string[];
}

export interface LiveMapResponse {
  couriers: LiveMapCourier[];
  shipments?: Shipment[];
  currencySymbol?: string;
}

export interface RecipientLookupResult {
  found: boolean;
  name?: string;
  phone?: string;
  governorateId?: string;
  governorateName?: string;
  areaId?: string;
  areaName?: string;
  address?: string;
  streetAddress?: string;
  addressDetail?: string;
  contentDescription?: string;
  notes?: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  ordersCount?: number;
  matches?: RecipientLookupResult[];
}

export interface QuickOrderDraft {
  localId: string;
  customerPhone: string;
  customerName: string;
  governorateId: string;
  areaId: string;
  neighborhoodId?: string;
  address: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  contentDescription: string;
  quantity?: number;
  paymentMethod: PaymentMethod;
  codAmount: number;
  shippingFee?: number;
  notes: string;
  isDraft?: boolean;
  lastError?: string;
}

export interface BatchSummaryInfo {
  ordersCount?: number;
  batchesCount?: number;
  maxDistanceKm?: number;
  message?: string;
}

export type DispatchBatchStatusKey =
  | 'offering'
  | 'assigned'
  | 'needs_manual'
  | 'completed'
  | 'cancelled'
  | 'other';

export interface DispatchBatchItem {
  id: string;
  code?: string;
  status: DispatchBatchStatusKey;
  statusRaw?: string;
  statusLabel?: string;
  wave?: number;
  courierName?: string;
  courierPhone?: string;
  ordersCount: number;
  maxDistanceKm?: number;
  routeLabel?: string;
  trackingNumbers: string[];
  updatedAt?: string;
}

export interface QuickBatchFailedItem {
  index?: number;
  phone?: string;
  customerName?: string;
  error: string;
}

export interface QuickBatchSubmitResult {
  message: string;
  batchIds: string[];
  trackingNumbers: string[];
  ordersCount: number;
  batchesSummary: BatchSummaryInfo | null;
  batches: DispatchBatchItem[];
  failedOrders?: QuickBatchFailedItem[];
}

export interface BatchStatusResponse {
  batches: DispatchBatchItem[];
  batchesSummary: BatchSummaryInfo | null;
  hasOffering: boolean;
  message?: string;
}

/* ==================== Smart Bulk Shipment Import ==================== */

export interface ImportSheetInfo {
  index: number;
  name: string;
  rowCount?: number;
}

export interface ImportFieldOption {
  key: string;
  label: string;
  required?: boolean;
}

export interface ImportPreviewResponse {
  stageToken: string;
  format: string;
  sheets: ImportSheetInfo[];
  activeSheetIndex: number;
  headers: string[];
  sampleRows: Array<Record<string, string> | string[]>;
  suggestedMap: Record<string, string>;
  fieldOptions: ImportFieldOption[];
  totalRows: number;
  isSingleMap: boolean;
  message?: string;
}

export interface ImportGeoOption {
  id: string;
  name: string;
  governorateId?: string;
  areaId?: string;
  shippingFee?: number;
}

export interface ImportReferences {
  governorates: ImportGeoOption[];
  areas: ImportGeoOption[];
  neighborhoods: ImportGeoOption[];
  neighborhoodsByArea: Record<string, ImportGeoOption[]>;
}

export type ImportRowStatus = 'valid' | 'warning' | 'error' | 'skipped';

export interface ImportBatchRow {
  rowIndex: number;
  status: ImportRowStatus;
  receiverName: string;
  receiverPhone: string;
  codAmount: number;
  shippingFee: number;
  address: string;
  notes: string;
  contentDescription: string;
  quantity: number;
  paymentMethod: string;
  governorateId: string;
  governorateName: string;
  areaId: string;
  areaName: string;
  neighborhoodId: string;
  neighborhoodName: string;
  originalGeoText?: string;
  originalGovernorateText?: string;
  originalAreaText?: string;
  originalNeighborhoodText?: string;
  geoConfidence?: string;
  geoMatchSource?: string;
  isGeoAutoCorrected: boolean;
  warnings: string[];
  errors: string[];
  deleted?: boolean;
  raw?: Record<string, unknown>;
}

export interface ImportBuildBatchResponse {
  batchId?: string;
  batchToken: string;
  status?: string;
  totalRows: number;
  validRows: number;
  warningRows: number;
  errorRows: number;
  geoAutoCorrectedCount: number;
  rows: ImportBatchRow[];
  references: ImportReferences;
  isSingleMap: boolean;
  currencySymbol?: string;
  message?: string;
}

export interface ImportBatchSummary {
  batchId?: string;
  batchToken: string;
  status: string;
  statusLabel?: string;
  sourceName?: string;
  format?: string;
  totalRows: number;
  validRows: number;
  warningRows: number;
  errorRows: number;
  importedCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ImportConfirmResult {
  batchId?: string;
  batchToken?: string;
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  trackingNumbers: string[];
  message: string;
}
