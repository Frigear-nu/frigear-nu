// Pure helpers, safe to import from the Vue app as well as Nitro code.
import type { FormDefinition } from '../../types'

export type * from '../../types'

export { interpolate, defaultMessages, newId } from './text'
export { translate, readTranslated, writeTranslated, expandTranslated, collapseTranslated } from '@frigear-nu/ui/translated'
export type { MessageTranslator, TranslateParams } from './text'
export { evaluateCondition, resolveVisibility, isFieldVisible, isInputField, isAnswerField } from './conditions'
export type { Answers, VisibleStep } from './conditions'
export { buildFormSchema, buildFieldSchema, validatedFields } from './schema'
export type { SchemaOptions } from './schema'
export {
  fieldTypes, arrayMove, moveField, moveStep, dropIndex, insertField, insertStep, removeField, updateField, updateStep, duplicateField,
  createField, createStep, removeStep, changeMode, pruneReferences, renameFieldKey, allFieldKeys, uniqueFieldKey, lookupFillFields, setLookup, uniqueStepId,
  setEmailRecipients, patchEmailDelivery, setRouteField, setRoute, setStorage, setDrafts, setAccess, storageWarnings, emailFieldKeys, routableFields,
} from './builder'
export type { FieldPosition } from './builder'
export { formDefinitionSchema, accessSchema, defaultAccess, resolveAccess, parseFormDefinition, resolveEmailDelivery } from './definition'
export type { FormDefinitionInput } from './definition'

/** Typed identity helper for authoring definitions (seed files, tests). */
export function defineForm<const T extends FormDefinition>(definition: T): T {
  return definition
}

export { renderMarkdown } from './markdown'
export { captchaProviders, normalizeCaptchaProvider, resolveCaptcha } from './captcha'
export { previewPayload, previewScale, PREVIEW_WIDTHS } from './preview'
export type { PreviewDevice } from './preview'
export {
  renderAnswers, formatValue, escapeHtml, answersToText, answersToHtml, composeEmail, renderTemplateText, renderTemplateHtml, renderTemplateLine,
  templateVariables, availableVariables, unknownBodyVariables, sampleAnswers, staticVariables,
} from './template'
export type { RenderedAnswer, EmailContext } from './template'
export {
  allPhoneCountries, phoneCountries, defaultPhoneCountry, countryName, composePhone, parsePhone, phoneIssue, isPhoneCountry, isCountryPhone,
} from './phone'
export type { PhoneCountry } from './phone'
export { embedMode } from './embed'
export type { EmbedMode } from './embed'
export { isFormOpen, nextFormOpening } from './schedule'
export { formsApi } from './api'
export { formDraftKey, draftableType, formDraftAnswers, parseFormDraft, applyFormDraft } from './draft'
export type { FormDraft } from './draft'
export { COMPANY_LOOKUP_COUNTRIES, isCompanyLookupCountry, isValidCompanyNumber, normalizeCompanyNumber } from './company'
