/**
 * ComplyDesk backend entry point. Every exported function is deployed to
 * Cloud Functions (region asia-south1). Clients only read Firestore directly;
 * every change goes through one of these server-authorised functions.
 */
export { createCompany, updateCompany, setCompanyStatus, upsertEstablishment, upsertMember, setUserActive, setSuperAdmin, updateMyProfile, issueLoginLink, setUserPassword } from "./api/companies";
export { saveLookups, saveSystemSettings, saveNotificationSettings, saveStatutoryReference, saveTemplate, loadFactoryLibrary } from "./api/config";
export { saveDefinition, decideDefinition, setDefinitionStatus, duplicateDefinition, importDefinitions } from "./api/definitions";
export { generateRecommendations, decideRecommendation } from "./api/recommendations";
export { evaluateApplicability, generateObligations, createEventObligation, assignObligation } from "./api/obligations";
export { transitionObligation } from "./api/workflow";
export { beginEvidenceUpload, completeEvidenceUpload, withdrawEvidence } from "./api/evidence";
export { dailyMaintenance, runMaintenance } from "./api/maintenance";
export { registerDevice } from "./api/devices";
export {
  getPublicPlans, startTrial, updateBillingDetails, startCheckout, payPracticeCheckout, confirmPayment, cancelAutoRenew, razorpayWebhook,
  saveBillingSettings, getPaymentSetup, getAccountUsage, recordManualPayment, extendAccount, setAccountPaused, resolvePayment,
} from "./api/billing";
