import type { FinancialSummary } from '@/lib/finance';
import type {
  EventCustomFieldCondition,
  EventCustomFieldDefinition,
  EventCustomFieldType,
  LanguageProficiencyMatrix,
  LanguageSkillKey,
  ParticipantEventData,
  ParticipantEventDataValue,
} from '@/lib/eventData';

export type {
  EventCustomFieldCondition,
  EventCustomFieldDefinition,
  EventCustomFieldType,
  LanguageProficiencyMatrix,
  LanguageSkillKey,
  ParticipantEventData,
  ParticipantEventDataValue,
};

export type EventRole = 'EVENT_ADMIN' | 'TREASURER' | 'COORDINATOR' | 'MEDICAL_STAFF' | 'VIEWER';
export type GlobalRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER';
export type DetailTab = 'finance' | 'profile' | 'logistics' | 'medical' | 'communications' | 'incidents';

export interface EventPermissions {
  isSuperAdmin: boolean;
  isEventAdmin: boolean;
  canManageFinance: boolean;
  canManageMedical: boolean;
  canEditParticipants: boolean;
  canManageCrm: boolean;
  canManageDocuments: boolean;
  canManageEventPage: boolean;
  canDeleteParticipants: boolean;
  canGeolocateParticipants: boolean;
  canView: boolean;
  role: 'SUPER_ADMIN' | EventRole | 'NONE';
  title: string;
}

export interface EventRoleInfoDTO {
  eventId: string;
  eventCode: string;
  eventName: string;
  shortName?: string | null;
  flagEmoji?: string | null;
  role: string;
  title?: string | null;
}

export interface UserSessionDTO {
  id: string;
  email: string;
  name: string;
  role: string;
  eventRoles?: EventRoleInfoDTO[];
}

export interface EventSummary {
  id: string;
  code: string;
  name: string;
  shortName?: string | null;
  type?: string;
  description?: string | null;
  country?: string | null;
  city?: string | null;
  flagEmoji?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  currency: string;
  isActive?: boolean;
  isDefault?: boolean;
  themeColor?: string | null;
  accentColor?: string | null;
  bannerUrl?: string | null;
  isPublicPagePublished?: boolean;
  publicHeadline?: string | null;
  publicSummary?: string | null;
  venueDetails?: string | null;
  registrationInfo?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  officialWebsiteUrl?: string | null;
  highlightsJson?: string | null;
  customFieldsSchema?: EventCustomFieldDefinition[] | null;
  userRole?: string;
  userTitle?: string;
  isActiveSelection?: boolean;
  _count?: {
    participants?: number;
    memberships?: number;
    plans?: number;
    documents?: number;
  };
}

export interface TeamMemberDTO {
  id: string;
  userId: string;
  eventId: string;
  role: string;
  title?: string | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
}

export interface InstallmentDTO {
  id: string;
  planId?: string;
  installmentNumber: number;
  title: string;
  dueDate: string | Date;
  amount: number;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface PaymentPlanDTO {
  id: string;
  eventId?: string | null;
  roleKey: string;
  name: string;
  totalAmount: number;
  currency: string;
  description?: string | null;
  installments?: InstallmentDTO[];
  _count?: {
    participants?: number;
  };
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface EventDetail extends EventSummary {
  plans?: PaymentPlanDTO[];
  memberships?: TeamMemberDTO[];
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface PaymentDTO {
  id: string;
  participantId: string;
  amount: number;
  paymentDate: string | Date;
  paymentMethod: string;
  transactionReference?: string | null;
  receiptUrl?: string | null;
  filloutSubmissionId?: string | null;
  source?: string | null;
  notes?: string | null;
  verificationStatus?: string | null;
  verifiedById?: string | null;
  verifiedAt?: string | Date | null;
  rejectionReason?: string | null;
  registeredById?: string | null;
  registeredBy?: {
    id?: string;
    name: string;
    email: string;
  } | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface MedicalRecordDTO {
  id?: string;
  participantId?: string;
  qrAccessCode?: string;
  bloodType?: string | null;
  bloodTypeVerifiedLab?: boolean;
  heightCm?: number | null;
  weightKg?: number | null;
  weightRecordedAt?: string | Date | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  emergencyContactEmail?: string | null;
  emergencyContactLanguage?: string | null;
  emergencyContactNationality?: string | null;
  emergencyContactAddress?: string | null;
  emergencyContactCommune?: string | null;
  insuranceCompany?: string | null;
  insurancePolicyNumber?: string | null;
  insuranceEmergencyPhone?: string | null;
  insuranceSource?: 'MEDICAL_RECORD' | 'PARTICIPANT_INSURANCE' | 'EVENT_POLICY' | null;
  hasDrugAllergies?: boolean;
  noKnownDrugAllergies?: boolean;
  drugAllergiesES?: string | null;
  drugAllergiesEN?: string | null;
  drugAllergiesPL?: string | null;
  hasSevereAllergies?: boolean;
  carriesEpiPen?: boolean;
  allergiesES?: string | null;
  allergiesEN?: string | null;
  allergiesPL?: string | null;
  foodAllergiesJson?: string | null;
  allergySeverityDetails?: string | null;
  hasChronicConditions?: boolean;
  chronicConditionsES?: string | null;
  chronicConditionsEN?: string | null;
  chronicConditionsPL?: string | null;
  emergencyActionPlanES?: string | null;
  emergencyActionPlanEN?: string | null;
  emergencyActionPlanPL?: string | null;
  takesRegularMedication?: boolean;
  requiresColdChainMedication?: boolean;
  requiresBatteryCharging?: boolean;
  requiresPermanentPower?: boolean;
  currentMedicationsES?: string | null;
  currentMedicationsEN?: string | null;
  currentMedicationsPL?: string | null;
  hasReligiousHealthBeliefs?: boolean;
  religiousHealthBeliefsNote?: string | null;
  dietaryRestrictionsES?: string | null;
  dietaryRestrictionsEN?: string | null;
  dietaryRestrictionsPL?: string | null;
  tetanusVaccinated?: boolean | null;
  tetanusLastDoseYear?: string | null;
  diphtheriaVaccinated?: boolean | null;
  diphtheriaLastDoseYear?: string | null;
  tickBorneEncephalitisVaccinated?: boolean | null;
  mmrVaccinated?: boolean | null;
  vaccinationRecordsES?: string | null;
  vaccinationRecordsEN?: string | null;
  vaccinationRecordsPL?: string | null;
  pastSurgeriesInjuriesES?: string | null;
  pastSurgeriesInjuriesEN?: string | null;
  pastSurgeriesInjuriesPL?: string | null;
  devicesImplantsES?: string | null;
  devicesImplantsEN?: string | null;
  devicesImplantsPL?: string | null;
  physicalLimitationsES?: string | null;
  physicalLimitationsEN?: string | null;
  physicalLimitationsPL?: string | null;
  activityComfortJson?: string | null;
  requiresGenderNeutralBathrooms?: boolean;
  hasMobilityLimitations?: boolean;
  usesWheelchair?: boolean;
  usesWalkingAid?: boolean;
  hasOtherMobilityNeeds?: boolean;
  requiresLargerTent?: boolean;
  hasVisibleDisability?: boolean;
  hasNonVisibleDisability?: boolean;
  disabilityAdaptationsNote?: string | null;
  hasBlindness?: boolean;
  hasSignificantVisualImpairment?: boolean;
  hasDeafness?: boolean;
  hasSignificantHearingImpairment?: boolean;
  hasHandArmLimitation?: boolean;
  requiresPersonalCaregiver?: boolean;
  personalCaregiverDetails?: string | null;
  emergencyTreatmentConsent?: boolean;
  declaredByName?: string | null;
  declaredByRut?: string | null;
  declaredByRole?: string | null;
  declaredAt?: string | Date | null;
  completionStatus: string;
  lastUpdatedIp?: string | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface ParticipantReferenceDTO {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  contingentRole?: string;
  unitName?: string | null;
  cupoCode?: string | null;
  email?: string;
  phone?: string | null;
}

export interface IncidentReferenceDTO {
  id: string;
  ticketNumber: string;
  title: string;
  status: string;
  priority: string;
  category: string;
}

export interface EmailMessageDTO {
  id: string;
  eventId?: string;
  accountId?: string | null;
  googleMessageId?: string | null;
  googleThreadId?: string | null;
  senderEmail: string;
  senderName?: string | null;
  recipientEmail?: string | null;
  subject: string;
  snippet?: string | null;
  bodyText?: string | null;
  bodyHtml?: string | null;
  date: string | Date;
  hasAttachments: boolean;
  labels?: string | null;
  isSent?: boolean;
  participantId?: string | null;
  participant?: ParticipantReferenceDTO | null;
  matchMethod?: string | null;
  ticketId?: string | null;
  ticket?: IncidentReferenceDTO | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface IncidentCommentDTO {
  id: string;
  incidentId?: string;
  userId?: string | null;
  authorName: string;
  content: string;
  isInternal: boolean;
  createdAt: string | Date;
}

export interface IncidentDTO {
  id: string;
  ticketNumber: string;
  eventId: string;
  participantId?: string | null;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  assignedToId?: string | null;
  assignedTo?: {
    id: string;
    name: string;
    email?: string;
  } | null;
  createdById?: string | null;
  createdBy?: {
    id: string;
    name: string;
    email?: string;
  } | null;
  resolutionNotes?: string | null;
  resolvedAt?: string | Date | null;
  createdAt: string | Date;
  updatedAt?: string | Date;
  participant?: ParticipantReferenceDTO;
  comments?: IncidentCommentDTO[];
  messages?: EmailMessageDTO[];
  _count?: {
    messages?: number;
    comments?: number;
  };
}

export interface ParticipantDTO {
  id: string;
  eventId?: string | null;
  rut: string;
  rutClean?: string | null;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  email?: string;
  phone?: string | null;
  birthDate?: string | Date | null;
  gender?: string | null;
  address?: string | null;
  commune?: string | null;
  city?: string | null;
  homeLatitude?: number | null;
  homeLongitude?: number | null;
  nationality?: string | null;
  secondNationality?: string | null;
  passportType?: string | null;
  passportNumber?: string | null;
  passportIssuedAt?: string | Date | null;
  passportExpiresAt?: string | Date | null;
  passportCountry?: string | null;
  passportImageUrl?: string | null;
  englishFluency?: string | null;
  idCardUrl?: string | null;
  previousEvents?: string | null;
  dietaryRestrictions?: string | null;
  medicalNotes?: string | null;
  guardianName?: string | null;
  guardianRelationship?: string | null;
  guardianPhone?: string | null;
  guardianEmail?: string | null;
  scoutZone?: string | null;
  scoutZoneId?: string | null;
  scoutDistrict?: string | null;
  scoutDistrictId?: string | null;
  scoutGroup?: string | null;
  scoutGroupId?: string | null;
  scoutCurrentRole?: string | null;
  scoutTrainingLevel?: string | null;
  scoutMemberNumber?: string | null;
  groupLeaderName?: string | null;
  groupLeaderEmail?: string | null;
  groupLeaderPhone?: string | null;
  activeRegistrations?: string | null;
  contingentRole?: string;
  status?: string;
  withdrawnAt?: string | Date | null;
  unitOrPatrol?: string | null;
  cupoCode?: string | null;
  territorium?: string | null;
  unit?: string | null;
  unitName?: string | null;
  patrol?: string | null;
  patrolName?: string | null;
  patrolCode?: string | null;
  isPatrolLeaderAdult?: boolean;
  isUnitLeader?: boolean;
  uniformSize?: string | null;
  polandRegistered?: string | null;
  feeType?: string | null;
  feeEnrollmentType?: string | null;
  calendarUrl?: string | null;
  totalPaidSheet?: number | null;
  targetFeeUSD?: number | null;
  dueToDateUSD?: number | null;
  debtFinalUSD?: number | null;
  debtToDateUSD?: number | null;
  overpaymentUSD?: number | null;
  financialStatusSheet?: string | null;
  planId?: string | null;
  plan?: PaymentPlanDTO | null;
  payments?: PaymentDTO[];
  medicalRecord?: MedicalRecordDTO | null;
  emailMessages?: EmailMessageDTO[];
  incidents?: IncidentDTO[];
  kitSizes?: ParticipantKitSizeDTO[];
  financial?: FinancialSummary;
  lat?: number | null;
  lon?: number | null;
  timestamp?: string | Date | null;
  activeDeviceCount?: number;
  locationSharingEnabled?: boolean;
  notes?: string | null;
  birthCountry?: string | null;
  birthPlace?: string | null;
  religion?: string | null;
  motherFirstName?: string | null;
  fatherFirstName?: string | null;
  motherLastName?: string | null;
  otherScoutGroup?: string | null;
  requestedRole?: string | null;
  participationAuthorization?: string | null;
  acceptedPublishedInfo?: boolean;
  acceptedPersonalDataUse?: boolean;
  acceptedCodeOfConduct?: boolean;
  acceptedTravelRules?: boolean;
  consentSignatureName?: string | null;
  gdprAccepted?: boolean;
  eventData?: ParticipantEventData | null;
  event?: {
    id: string;
    code: string;
    name: string;
    shortName?: string | null;
    customFieldsSchema?: EventCustomFieldDefinition[] | null;
  } | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface DashboardStatsDTO {
  summary: {
    totalParticipants: number;
    totalRegistered?: number;
    totalProjectedUSD: number;
    totalCollectedUSD: number;
    bajaCollectedUSD?: number;
    totalOutstandingUSD: number;
    totalOverdueUSD: number;
    countAlDia: number;
    countEnMora: number;
    countCompletado: number;
    countBaja: number;
    roleCounts: Record<string, number>;
    statusCounts: Record<string, number>;
  };
  event: EventSummary | null;
  permissions: EventPermissions | null;
  totalParticipants: number;
  totalProjectedUSD: number;
  totalCollectedUSD: number;
  totalOutstandingUSD: number;
  totalOverdueUSD: number;
  collectionPercentage: number;
  currency: string;
  financialSummary: {
    completado: number;
    alDia: number;
    enMora: number;
    baja: number;
  };
  roleBreakdown: Record<string, number>;
  statusBreakdown: Record<string, number>;
  medicalSummary: {
    completadas: number;
    pendientes: number;
    alergiasSeveras: number;
    portaEpiPen: number;
    cadenaFrio: number;
  };
}

export interface ImportErrorRow {
  row: number;
  rut?: string;
  reason: string;
}

export interface ImportResultDTO {
  success: boolean;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  errorsCount: number;
  errors: ImportErrorRow[];
}

export interface PaymentLedgerItemDTO extends PaymentDTO {
  participant: ParticipantReferenceDTO;
}

export interface PaymentsLedgerSummaryDTO {
  totalAmount: number;
  totalCount: number;
  filloutCount: number;
  portalCount?: number;
  withReceiptCount: number;
  last30DaysAmount: number;
  pendingReviewCount?: number;
  pendingReviewAmount?: number;
  rejectedCount?: number;
  sourceCounts: Record<string, number>;
}

export interface PublicEventDTO {
  id: string;
  code: string;
  name: string;
  shortName?: string | null;
  flagEmoji?: string | null;
  currency: string;
  country?: string | null;
  city?: string | null;
  isDefault?: boolean;
  customFieldsSchema?: EventCustomFieldDefinition[] | null;
}

export interface PublicParticipantLookupDTO {
  found: boolean;
  maskedName?: string;
  scoutGroup?: string | null;
  unitName?: string | null;
  cupoCode?: string | null;
  roleLabel?: string;
  error?: string;
}

export interface GroupAllocationInputDTO {
  rut: string;
  participantId?: string;
  amount: number;
  groupName?: string;
}

export interface PaymentsLedgerResponseDTO {
  payments: PaymentLedgerItemDTO[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: PaymentsLedgerSummaryDTO;
  currency: string;
}

export interface ParticipantsListResponseDTO {
  participants: ParticipantDTO[];
  count: number;
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface KitSizeGuideRow {
  size: string;
  chestCm?: string;
  lengthCm?: string;
  waistCm?: string;
  hipCm?: string;
  sleeveCm?: string;
  headCm?: string;
  neckCm?: string;
  note?: string;
}

export interface EventKitItemDTO {
  id: string;
  eventId: string;
  code: string;
  name: string;
  category: string;
  description?: string | null;
  availableSizes: string[];
  availableFits: string[];
  sizeGuide: KitSizeGuideRow[];
  includedQuantity: number;
  isRequired: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface ParticipantKitSizeDTO {
  id?: string;
  kitItemId: string;
  size: string;
  fit?: string | null;
  notes?: string | null;
  confirmedAt?: string | Date;
  updatedAt?: string | Date;
  kitItem?: {
    id: string;
    code: string;
    name: string;
    category: string;
    includedQuantity: number;
  };
}

export interface PortalHouseholdMemberDTO {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  contingentRole: string;
  eventName?: string | null;
  eventCode?: string | null;
}

export interface PortalPatrolMedicalMemberSummaryDTO {
  id: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  contingentRole: string;
  cupoCode?: string | null;
  bloodType?: string | null;
  weightKg?: number | null;
  isMinor: boolean;
  ageYears?: number | null;
  completionStatus: string;
  qrAccessCode?: string | null;
  hasDrugAllergies: boolean;
  hasSevereAllergies: boolean;
  carriesEpiPen: boolean;
  requiresColdChainMedication: boolean;
  requiresPermanentPower: boolean;
  hasChronicConditions: boolean;
  takesRegularMedication: boolean;
  hasReligiousHealthBeliefs: boolean;
  hasEmergencyActionPlan: boolean;
  requiresLargerTent: boolean;
  requiresGenderNeutralBathrooms: boolean;
  requiresPersonalCaregiver: boolean;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
}

export interface PortalPatrolMedicalSummaryDTO {
  unitName: string | null;
  patrolName: string;
  memberCount: number;
  completedCount: number;
  criticalAlertsCount: number;
  drugAllergyCount: number;
  severeAllergyCount: number;
  epiPenCount: number;
  coldChainCount: number;
  members: PortalPatrolMedicalMemberSummaryDTO[];
}

export interface PortalMeResponseDTO {
  participant: ParticipantDTO;
  event: PublicEventDTO | null;
  household: PortalHouseholdMemberDTO[];
  kitItems: EventKitItemDTO[];
  kitSizes: ParticipantKitSizeDTO[];
  eventDocuments?: EventDocumentDTO[];
  qrEmergencyUrl?: string | null;
  qrDataUrl?: string | null;
  patrolMedical?: PortalPatrolMedicalSummaryDTO | null;
  sessionEmail: string;
}

export interface PortalTicketMessageDTO {
  id: string;
  authorName: string;
  content: string;
  fromParticipant: boolean;
  createdAt: string | Date;
}

export interface PortalTicketDTO {
  id: string;
  ticketNumber: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  resolutionNotes?: string | null;
  resolvedAt?: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  messages: PortalTicketMessageDTO[];
}

export type EventDocumentCategory =
  | 'CIRCULAR'
  | 'INFORMATIVO'
  | 'FICHA'
  | 'REGLAMENTO'
  | 'GUIA'
  | 'OTRO';

export type EventDocumentAudience =
  | 'GENERAL'
  | 'PARTICIPANTES'
  | 'APODERADOS'
  | 'DIRIGENTES'
  | 'IST';

export type EventDocumentStorageType = 'UPLOAD' | 'EXTERNAL_LINK';

export interface EventHighlightDTO {
  id: string;
  title: string;
  content: string;
  dateLabel?: string;
  badge?: string;
}

export interface EventDocumentDTO {
  id: string;
  eventId: string;
  title: string;
  summary?: string | null;
  category: EventDocumentCategory | string;
  documentCode?: string | null;
  audience: EventDocumentAudience | string;
  storageType: EventDocumentStorageType | string;
  externalUrl?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  isPublished: boolean;
  isPinned: boolean;
  publishedAt?: string | Date | null;
  downloadCount: number;
  uploadedById?: string | null;
  uploadedBy?: {
    id: string;
    name: string;
    email?: string;
  } | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface PublicEventListItemDTO extends PublicEventDTO {
  type?: string;
  description?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  themeColor?: string | null;
  accentColor?: string | null;
  bannerUrl?: string | null;
  isPublicPagePublished: boolean;
  publicHeadline?: string | null;
  publicSummary?: string | null;
  contactEmail?: string | null;
  publishedDocumentsCount: number;
}

export interface PublicEventPlanSummaryDTO {
  id: string;
  roleKey: string;
  name: string;
  totalAmount: number;
  currency: string;
  description?: string | null;
  installments: Array<{
    id: string;
    installmentNumber: number;
    title: string;
    dueDate: string | Date;
    amount: number;
  }>;
}

export interface PublicEventPageDTO {
  published: boolean;
  isStaffPreview?: boolean;
  event: {
    id: string;
    code: string;
    name: string;
    shortName?: string | null;
    type?: string;
    description?: string | null;
    country?: string | null;
    city?: string | null;
    flagEmoji?: string | null;
    startDate?: string | Date | null;
    endDate?: string | Date | null;
    currency?: string;
    themeColor?: string | null;
    accentColor?: string | null;
    bannerUrl?: string | null;
    isPublicPagePublished?: boolean;
    publicHeadline?: string | null;
    publicSummary?: string | null;
    venueDetails?: string | null;
    registrationInfo?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    officialWebsiteUrl?: string | null;
  };
  highlights?: EventHighlightDTO[];
  plans?: PublicEventPlanSummaryDTO[];
  documents?: EventDocumentDTO[];
}

export interface KitMatrixCellDTO {
  size: string;
  fit: string;
  count: number;
  units: number;
}

export interface KitItemSummaryDTO {
  item: EventKitItemDTO;
  totalConfirmedParticipants: number;
  totalUnits: number;
  breakdown: KitMatrixCellDTO[];
}

export interface KitParticipantRowDTO {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  contingentRole: string;
  scoutGroup?: string | null;
  unitName?: string | null;
  cupoCode?: string | null;
  uniformSize?: string | null;
  kitStatus: 'COMPLETED' | 'PARTIAL' | 'PENDING';
  selections: ParticipantKitSizeDTO[];
}

export interface KitMatrixSummaryDTO {
  items: EventKitItemDTO[];
  totalsByItem: KitItemSummaryDTO[];
  completedParticipants: number;
  partialParticipants: number;
  pendingParticipants: number;
  totalActiveParticipants: number;
  participants: KitParticipantRowDTO[];
}

export interface PanelEventSummary {
  id: string;
  code: string;
  name: string;
  shortName?: string | null;
  currency: string;
  country?: string | null;
  city?: string | null;
  flagEmoji?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  daysToStart: number | null;
}

export interface PanelUnitRow {
  name: string;
  total: number;
  jovenes: number;
  dirigentes: number;
  otros: number;
  patrolsCount: number;
  targetSize: number;
}

export interface PanelCrmStatusCounts {
  ABIERTA: number;
  EN_PROCESO: number;
  ESPERANDO_RESPUESTA: number;
  RESUELTA: number;
  CERRADA: number;
}

export interface PanelCrmUserRow {
  userId: string | null;
  userName: string;
  userEmail?: string | null;
  isUnassigned: boolean;
  total: number;
  openCount: number;
  counts: PanelCrmStatusCounts;
}

export interface PanelKitItemProgress {
  id: string;
  code: string;
  name: string;
  category: string;
  isRequired: boolean;
  confirmedCount: number;
  completionPct: number;
}

export interface PanelBulkCampaignRow {
  id: string;
  subjectTemplate: string;
  createdAt: string;
  status: string;
  sentCount: number;
  failedCount: number;
  openedCount: number;
  openRate: number;
  createdByName?: string | null;
}

export interface PanelDistributionRow {
  name: string;
  count: number;
  pct: number;
}

export interface PanelDashboardDTO {
  event: PanelEventSummary | null;
  participants: {
    totalRegistered: number;
    activeConfirmed: number;
    activeNonBaja: number;
    preInscritos: number;
    listaEspera: number;
    bajas: number;
    retentionRatePct: number;
    byRole: {
      JOVEN: number;
      DIRIGENTE: number;
      IST: number;
      CMT: number;
    };
    byStatus: {
      CONFIRMADO: number;
      PRE_INSCRITO: number;
      LISTA_ESPERA: number;
      RETIRADO: number;
    };
  };
  organization: {
    totalUnits: number;
    totalPatrols: number;
    unitEligibleCount: number;
    assignedToUnitCount: number;
    unitCoveragePct: number;
    unassignedUnitCount: number;
    youthCount: number;
    assignedToPatrolCount: number;
    patrolCoveragePct: number;
    unassignedPatrolCount: number;
    avgPerUnit: number;
    avgPerPatrol: number;
    units: PanelUnitRow[];
  };
  finance: {
    currency: string;
    totalProjected: number;
    totalCollected: number;
    bajaCollected: number;
    totalOutstanding: number;
    totalOverdue: number;
    collectionPct: number;
    counts: {
      completado: number;
      alDia: number;
      enMora: number;
      baja: number;
    };
    pendingReviewCount: number;
    pendingReviewAmount: number;
    paymentsLast30DaysCount: number;
    paymentsLast30DaysAmount: number;
  };
  kit: {
    totalActiveParticipants: number;
    completedParticipants: number;
    partialParticipants: number;
    pendingParticipants: number;
    completionPct: number;
    requiredItemsCount: number;
    totalActiveItemsCount: number;
    itemsProgress: PanelKitItemProgress[];
    uniformSheet: {
      informedCount: number;
      missingCount: number;
      informedPct: number;
    };
  };
  medical: {
    totalActive: number;
    verified: number;
    completed: number;
    pending: number;
    completionPct: number;
    alerts: {
      severeAllergies: number;
      epiPen: number;
      coldChain: number;
      chronicConditions: number;
      regularMedication: number;
      missingConsent: number;
    };
  };
  bulkEmail: {
    totalCampaigns: number;
    totalRecipients: number;
    totalSent: number;
    totalFailed: number;
    totalSkipped: number;
    totalOpened: number;
    overallSuccessRate: number;
    overallOpenRate: number;
    recentCampaigns: PanelBulkCampaignRow[];
  };
  crm: {
    total: number;
    openTotal: number;
    unassignedOpen: number;
    myPending: number;
    unassociatedEmailsCount: number;
    byStatus: PanelCrmStatusCounts;
    byPriority: {
      URGENTE: number;
      ALTA: number;
      MEDIA: number;
      BAJA: number;
    };
    byCategory: Record<string, number>;
    byUser: PanelCrmUserRow[];
  };
  strategic: {
    polandRegistration: {
      registered: number;
      notRegistered: number;
      pct: number;
    };
    portalAdoption: {
      activeUsersCount: number;
      pct: number;
    };
    documents: {
      publishedCount: number;
      totalDownloads: number;
    };
    byTerritorium: PanelDistributionRow[];
    topScoutZones: PanelDistributionRow[];
  };
}

// -------------------------------------------------------------
// GEOLOCALIZACIÓN ON-DEMAND Y DISPOSITIVOS MÓVILES / PWA
// -------------------------------------------------------------

export type DevicePlatform = 'ANDROID' | 'IOS' | 'WEB_PWA';
export type PushProviderType = 'EXPO' | 'WEB_PUSH' | 'NONE';
export type LocationPermissionLevel = 'ALWAYS' | 'WHEN_IN_USE' | 'DENIED' | 'UNKNOWN';
export type LocationTargetStatus =
  | 'PENDING'
  | 'RESPONDED'
  | 'NO_APP'
  | 'SHARING_DISABLED'
  | 'PUSH_FAILED'
  | 'EXPIRED';

export interface ParticipantLocationDeviceDTO {
  id: string;
  platform: DevicePlatform | string;
  pushProvider: PushProviderType | string;
  locationSharingEnabled: boolean;
  permissionLevel: LocationPermissionLevel | string;
  appVersion?: string | null;
  deviceName?: string | null;
  lastSeenAt: string | Date;
}

export interface GeolocationMapParticipantDTO {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
  chosenName?: string | null;
  contingentRole: string;
  status: string;
  cupoCode?: string | null;
  scoutGroup?: string | null;
  scoutZone?: string | null;
  unitName?: string | null;
  patrolName?: string | null;
  phone?: string | null;
  email?: string;
  lat: number | null;
  lon: number | null;
  timestamp: string | Date | null;
  hasLinkedApp: boolean;
  locationSharingEnabled: boolean;
  devices: ParticipantLocationDeviceDTO[];
  targetStatus?: LocationTargetStatus | null;
  pushModeSent?: string | null;
  respondedAt?: string | Date | null;
  targetErrorMessage?: string | null;
}

export interface LocationRequestSummaryDTO {
  id: string;
  eventId: string;
  requestedByName?: string | null;
  mode: string;
  totalTargets: number;
  linkedTargets: number;
  respondedCount: number;
  pendingCount: number;
  noAppCount: number;
  sharingDisabledCount: number;
  pushFailedCount: number;
  expiredCount: number;
  expiresAt: string | Date;
  createdAt: string | Date;
}

export interface GeolocationMapResponseDTO {
  event: {
    id: string;
    code: string;
    name: string;
    shortName?: string | null;
  } | null;
  summary: {
    totalFiltered: number;
    withLocation: number;
    withLinkedApp: number;
    sharingEnabled: number;
  };
  activeRequest: LocationRequestSummaryDTO | null;
  participants: GeolocationMapParticipantDTO[];
}

export interface CreateLocationRequestResponseDTO {
  success: boolean;
  request: LocationRequestSummaryDTO;
}

export interface ScoutGroupCatalogDTO {
  id: string;
  name: string;
  socioeconomicType?: string | null;
}

export interface ScoutDistrictCatalogDTO {
  id: string;
  name: string;
  groups: ScoutGroupCatalogDTO[];
}

export interface ScoutZoneCatalogDTO {
  id: string;
  name: string;
  districts: ScoutDistrictCatalogDTO[];
}
