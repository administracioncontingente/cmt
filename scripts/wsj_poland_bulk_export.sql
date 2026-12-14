-- ============================================================================
-- Exportación Bulk para Plataforma WSJ Polonia 2027 (Template-WSJ2026-pax.XLSX)
-- Ejecutar directamente en Supabase SQL Editor (luego "Download CSV")
-- Genera las 197 columnas de la hoja "Import Data" para el evento WSJ-2027
-- (excluye participantes en estado 'RETIRADO').
-- ============================================================================

WITH base AS (
  SELECT
    p.*,
    m."bloodType",
    m."emergencyContactName",
    m."emergencyContactPhone",
    m."emergencyContactRelation",
    m."emergencyContactEmail",
    m."emergencyContactNationality",
    m."emergencyContactAddress",
    m."emergencyContactCommune",
    m."hasDrugAllergies",
    m."hasSevereAllergies",
    m."allergiesEN",
    m."allergiesES",
    m."foodAllergiesJson",
    m."hasChronicConditions",
    m."chronicConditionsEN",
    m."chronicConditionsES",
    m."takesRegularMedication",
    m."currentMedicationsEN",
    m."currentMedicationsES",
    m."requiresColdChainMedication",
    m."requiresBatteryCharging",
    m."requiresPermanentPower",
    m."hasReligiousHealthBeliefs",
    m."religiousHealthBeliefsNote",
    m."dietaryRestrictionsEN",
    m."dietaryRestrictionsES",
    m."tetanusVaccinated",
    m."tetanusLastDoseYear",
    m."diphtheriaVaccinated",
    m."diphtheriaLastDoseYear",
    m."devicesImplantsEN",
    m."devicesImplantsES",
    m."activityComfortJson",
    m."hasMobilityLimitations",
    m."usesWheelchair",
    m."usesWalkingAid",
    m."hasOtherMobilityNeeds",
    m."requiresLargerTent",
    m."hasNonVisibleDisability",
    m."hasBlindness",
    m."hasSignificantVisualImpairment",
    m."hasDeafness",
    m."hasSignificantHearingImpairment",
    m."disabilityAdaptationsNote",
    m."requiresPersonalCaregiver",
    m."personalCaregiverDetails",
    l."arrivalLocation",
    l."arrivalDateTime",
    l."arrivalTransportMode",
    l."arrivalReference",
    l."departureLocation",
    l."departureDateTime",
    l."departureTransportMode",
    l."departureReference",
    -- JSONB seguros para alergias y confort sensorial
    CASE
      WHEN NULLIF(TRIM(COALESCE(m."foodAllergiesJson", '')), '') IS NOT NULL
           AND LEFT(TRIM(m."foodAllergiesJson"), 1) = '{'
      THEN m."foodAllergiesJson"::jsonb
      ELSE '{}'::jsonb
    END AS allergies_json,
    CASE
      WHEN NULLIF(TRIM(COALESCE(m."activityComfortJson", '')), '') IS NOT NULL
           AND LEFT(TRIM(m."activityComfortJson"), 1) = '{'
      THEN m."activityComfortJson"::jsonb
      ELSE '{}'::jsonb
    END AS comfort_json,
    -- Talla de polera (EventKitItem.code = 'POLERA')
    (
      SELECT pks."size"
      FROM "ParticipantKitSize" pks
      JOIN "EventKitItem" eki ON eki."id" = pks."kitItemId"
      WHERE pks."participantId" = p."id"
        AND eki."eventId" = e."id"
        AND UPPER(eki."code") = 'POLERA'
      LIMIT 1
    ) AS tshirt_size
  FROM "Participant" p
  JOIN "Event" e ON e."id" = p."eventId"
  LEFT JOIN "MedicalRecord" m ON m."participantId" = p."id"
  LEFT JOIN "ParticipantLogistics" l ON l."participantId" = p."id"
  WHERE e."code" = 'WSJ-2027'
    AND p."status" <> 'RETIRADO'
)
SELECT
  -- 1. Sub Category (RegistrationSubType)
  CASE
    WHEN b."contingentRole" IN ('Responsable de Patrulla', 'RESPONSABLE') THEN 'Adult Patrol Leaders'
    WHEN b."contingentRole" = 'CMT' THEN 'Contingent Management Team'
    WHEN b."contingentRole" = 'IST' THEN 'International Service Team'
    ELSE 'Youth Participants'
  END AS "Sub Category",
  -- 2. GDPR
  'Yes' AS "Please agree to the GDPR agreement",
  -- 3-5. Contingent & Patrol
  'Chile' AS "Contingent Country  Name",
  'Chile - Asociación de Guías y Scouts de Chile' AS "Contingent NSO Name",
  COALESCE(NULLIF(TRIM(b."patrolCode"), ''), NULLIF(TRIM(b."patrolName"), ''), '') AS "Patrol ID",
  -- 6-12. Nombres y filiación
  TRIM(b."firstName") AS "First Name",
  TRIM(CONCAT_WS(' ', NULLIF(TRIM(b."lastName"), ''), NULLIF(TRIM(b."secondLastName"), ''))) AS "Last Name",
  '' AS "Surname at birth (former family name(s))",
  TRIM(b."firstName") AS "Known as name",
  '' AS "Mother's First Name",
  '' AS "Father's First Name",
  '' AS "Mother's surname at birth",
  -- 13-19. Nacimiento, género, nacionalidad, RUT
  COALESCE(TO_CHAR(b."birthDate", 'DD/MM/YYYY'), '') AS "Date of Birth (dd.mm.yyy) [dd/MM/yyyy]",
  COALESCE(b."city", '') AS "Place of Birth",
  'Chile' AS "Country of birth",
  CASE
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'femenin%' THEN 'Female'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'masculin%' THEN 'Male'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%binario%' THEN 'Other'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%no especificar%' THEN 'Prefer not to say'
    ELSE ''
  END AS "Gender (please select)",
  '' AS "Religion(s)",
  CASE
    WHEN COALESCE(TRIM(b."nationality"), '') = '' OR LOWER(b."nationality") LIKE 'chilen%' OR LOWER(b."nationality") = 'chile' THEN 'Chile'
    ELSE TRIM(b."nationality")
  END AS "Nationality",
  COALESCE(b."rut", '') AS "National Identity Number",
  -- 20-27. Dirección, correo y teléfono
  COALESCE(b."address", '') AS "Address 1",
  '' AS "Address 2",
  COALESCE(b."city", b."commune", '') AS "City",
  COALESCE(b."commune", b."scoutZone", '') AS "State County",
  '' AS "Postcode",
  'Chile' AS "Country",
  COALESCE(b."email", '') AS "Email Address / Adresse e-mail",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."phone", '')), '') IS NULL THEN ''
    WHEN LEFT(TRIM(b."phone"), 1) = '+' THEN REGEXP_REPLACE(TRIM(b."phone"), '[^0-9+]', '', 'g')
    WHEN REGEXP_REPLACE(b."phone", '[^0-9]', '', 'g') LIKE '56%' THEN '+' || REGEXP_REPLACE(b."phone", '[^0-9]', '', 'g')
    WHEN LENGTH(REGEXP_REPLACE(b."phone", '[^0-9]', '', 'g')) = 9 THEN '+56' || REGEXP_REPLACE(b."phone", '[^0-9]', '', 'g')
    ELSE '+' || REGEXP_REPLACE(b."phone", '[^0-9]', '', 'g')
  END AS "Phone number (incl. country code +XX)",
  -- 28-31. Adult Carer (AC)
  CASE WHEN COALESCE(b."requiresPersonalCaregiver", false) THEN 'Yes' ELSE 'No' END AS "Needs Adult Carer (AC)?",
  '' AS "AC - First name(s)",
  '' AS "AC - Surname",
  '' AS "AC - Email address",
  -- 32-48. Idiomas (Nativo, Inglés, Francés, Español, Árabe)
  'Spanish' AS "What is your native language?",
  CASE b."englishFluency"
    WHEN 'No tiene conocimientos' THEN 'Not reading'
    WHEN 'Básico' THEN 'Basic'
    WHEN 'Conversacional' THEN 'Conversational'
    WHEN 'Competente' THEN 'Proficient'
    WHEN 'Fluido' THEN 'Fluent'
    WHEN 'Nativo' THEN 'Native'
    ELSE ''
  END AS "English reading proficiency",
  CASE b."englishFluency"
    WHEN 'No tiene conocimientos' THEN 'Not writing'
    WHEN 'Básico' THEN 'Basic'
    WHEN 'Conversacional' THEN 'Conversational'
    WHEN 'Competente' THEN 'Proficient'
    WHEN 'Fluido' THEN 'Fluent'
    WHEN 'Nativo' THEN 'Native'
    ELSE ''
  END AS "English writing proficiency",
  CASE b."englishFluency"
    WHEN 'No tiene conocimientos' THEN 'Not speaking'
    WHEN 'Básico' THEN 'Basic'
    WHEN 'Conversacional' THEN 'Conversational'
    WHEN 'Competente' THEN 'Proficient'
    WHEN 'Fluido' THEN 'Fluent'
    WHEN 'Nativo' THEN 'Native'
    ELSE ''
  END AS "English speaking proficiency",
  CASE b."englishFluency"
    WHEN 'No tiene conocimientos' THEN 'Not Listening'
    WHEN 'Básico' THEN 'Basic'
    WHEN 'Conversacional' THEN 'Conversational'
    WHEN 'Competente' THEN 'Proficient'
    WHEN 'Fluido' THEN 'Fluent'
    WHEN 'Nativo' THEN 'Native'
    ELSE ''
  END AS "English listening proficiency",
  'Not reading' AS "French reading proficiency",
  'Not writing' AS "French writing proficiency",
  'Not speaking' AS "French speaking proficiency",
  'Not listening' AS "French listening proficiency",
  'Native' AS "Spanish reading proficiency",
  'Native' AS "Spanish writing proficiency",
  'Native' AS "Spanish speaking proficiency",
  'Native' AS "Spanish listening proficiency",
  'Not reading' AS "Arabic reading proficiency",
  'Not writing' AS "Arabic writing proficiency",
  'Not speaking' AS "Arabic speaking proficiency",
  'Not listening' AS "Arabic listening proficiency",
  -- 49-55. Confort en actividades y sensorial
  CASE
    WHEN b.comfort_json ? 'onWater' THEN CASE WHEN (b.comfort_json ->> 'onWater')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable being on Water?",
  CASE
    WHEN b.comfort_json ? 'swimming' THEN CASE WHEN (b.comfort_json ->> 'swimming')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable being in Water?",
  CASE
    WHEN b.comfort_json ? 'balanceLoss' THEN CASE WHEN (b.comfort_json ->> 'balanceLoss')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable without balance?",
  CASE
    WHEN b.comfort_json ? 'largeCrowds' THEN CASE WHEN (b.comfort_json ->> 'largeCrowds')::boolean THEN 'I feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable in a large crowd?",
  CASE
    WHEN b.comfort_json ? 'flashingLights' THEN CASE WHEN (b.comfort_json ->> 'flashingLights')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable with flashing lights?",
  CASE
    WHEN b.comfort_json ? 'loudNoises' THEN CASE WHEN (b.comfort_json ->> 'loudNoises')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable with strong noise?",
  CASE
    WHEN b.comfort_json ? 'confinedSpaces' THEN CASE WHEN (b.comfort_json ->> 'confinedSpaces')::boolean THEN 'I do feel comfortable' ELSE 'I do not feel comfortable' END
    ELSE ''
  END AS "Comfortable in a confined space?",
  -- 56-60. Experiencia previa, polera, IST, vehículo
  COALESCE(b."previousEvents", '') AS "Prior WSJ Experience",
  CASE UPPER(TRIM(COALESCE(b.tshirt_size, '')))
    WHEN 'XS' THEN 'XS - (Chest 80-88cm)'
    WHEN 'S' THEN 'S (Chest 88-96cm)'
    WHEN 'M' THEN 'M (96-104cm)'
    WHEN 'L' THEN 'L (104-112cm)'
    WHEN 'XL' THEN 'XL (112-120cm)'
    WHEN 'XXL' THEN 'XXL (120-128cm)'
    WHEN '2XL' THEN 'XXL (120-128cm)'
    WHEN '3XL' THEN '3XL (128-136cm)'
    ELSE ''
  END AS "T-Shirt Size WSJ",
  'No' AS "Pre-selected IST for Contingent Pavilions",
  'No' AS "Pre-selected IST for Food Houses",
  '' AS "Car registration number (number plate)",
  -- 61-74. Apoderado / Tutor Legal
  COALESCE(NULLIF(SPLIT_PART(TRIM(COALESCE(b."guardianName", '')), ' ', 1), ''), '') AS "Guardian - Given name",
  COALESCE(NULLIF(TRIM(SUBSTRING(TRIM(COALESCE(b."guardianName", '')) FROM POSITION(' ' IN TRIM(COALESCE(b."guardianName", ''))) + 1)), ''), '') AS "Guardian - Surname",
  CASE
    WHEN LOWER(COALESCE(b."guardianRelationship", '')) ~ '(madre|padre|mamá|papá|mama|papa|parent)' THEN 'Parent'
    WHEN NULLIF(TRIM(COALESCE(b."guardianRelationship", '')), '') IS NOT NULL THEN 'Other'
    ELSE ''
  END AS "Guardian - Relationship",
  CASE
    WHEN LOWER(COALESCE(b."guardianRelationship", '')) ~ '(madre|padre|mamá|papá|mama|papa|parent)' THEN ''
    ELSE COALESCE(b."guardianRelationship", '')
  END AS "Parent/Guardian Other",
  CASE WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END AS "Guardian - Nationality",
  COALESCE(b."guardianEmail", '') AS "Guardian - Email address",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."guardianPhone", '')), '') IS NULL THEN ''
    WHEN LEFT(TRIM(b."guardianPhone"), 1) = '+' THEN REGEXP_REPLACE(TRIM(b."guardianPhone"), '[^0-9+]', '', 'g')
    WHEN REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g') LIKE '56%' THEN '+' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
    WHEN LENGTH(REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')) = 9 THEN '+56' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
    ELSE '+' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
  END AS "Guardian - Phone number",
  CASE WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Spanish' ELSE '' END AS "Guardian - Language",
  COALESCE(b."address", '') AS "Guardian - Home address 1",
  '' AS "Guardian - Home address 2",
  COALESCE(b."city", b."commune", '') AS "Guardian - City",
  COALESCE(b."commune", b."scoutZone", '') AS "Guardian - State",
  '' AS "Guardian - Postcode",
  CASE WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END AS "Guardian - Country",
  -- 75-81. Documento de viaje y Visa
  CASE WHEN NULLIF(TRIM(COALESCE(b."passportNumber", '')), '') IS NOT NULL THEN 'Ordinary passport' ELSE '' END AS "Travel Document Type",
  '' AS "Travel Doc Other",
  COALESCE(b."passportNumber", '') AS "Travel Document Number",
  '' AS "Travel Document Date of Issue",
  COALESCE(TO_CHAR(b."passportExpiresAt", 'DD/MM/YYYY'), '') AS "Travel Document Expiration Date",
  COALESCE(NULLIF(TRIM(b."passportCountry"), ''), CASE WHEN NULLIF(TRIM(COALESCE(b."passportNumber", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END) AS "Travel Document Issued By (Country)",
  'No, I do not need a visa' AS "Do you need a Visa to enter Poland?",
  -- 82-105. Visa Information (no requerida para pasaporte chileno < 90 días)
  '' AS "Visa Information",
  COALESCE(b."city", '') AS "Place of Birth (town/city)",
  'Chile' AS "Country of Birth",
  '' AS "Nationality at birth if different",
  COALESCE(b."secondNationality", '') AS "Other / Further nationalities",
  CASE
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'femenin%' THEN 'Female'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'masculin%' THEN 'Male'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%binario%' THEN 'X'
    ELSE ''
  END AS "Gender as in the travel document",
  '' AS "Civil Status",
  '' AS "Civil Status Other",
  '' AS "Current student status",
  '' AS "Family member CH or EU/EEA?",
  '' AS "Employer/School info",
  '' AS "Employer/School address 1",
  '' AS "Employer/School address 2",
  '' AS "Employer/School City",
  '' AS "Employer/School Postcode",
  '' AS "Employer/School State",
  '' AS "Employer/School Country",
  '' AS "Family relationship EU/EEA/CH (II)",
  '' AS "Family relationship EU/EEA/CH (III)",
  '' AS "Residence other than nationality",
  '' AS "If residence other than nationality",
  '' AS "Schengen Member State of first entry",
  '' AS "Fingerprints collected previously?",
  '' AS "Fingerprints date & visa sticker",
  -- 106-118. Llegada y Salida (ParticipantLogistics)
  '' AS "Arrival and Departure Information",
  '' AS "Arrival",
  COALESCE(b."arrivalLocation", '') AS "Arrival Location",
  COALESCE(TO_CHAR(b."arrivalDateTime", 'DD/MM/YYYY'), '') AS "Arrival Date",
  COALESCE(TO_CHAR(b."arrivalDateTime", 'HH24:MI'), '') AS "Arrival time",
  CASE UPPER(COALESCE(b."arrivalTransportMode", ''))
    WHEN 'AVION' THEN 'Flight'
    WHEN 'TREN' THEN 'Train'
    WHEN 'BARCO' THEN 'Ferry'
    WHEN 'BUS' THEN 'Bus'
    WHEN 'TRANSFER_OFICIAL' THEN 'Coach'
    WHEN 'AUTO' THEN 'Car'
    ELSE ''
  END AS "Arrival Type",
  COALESCE(b."arrivalReference", '') AS "Arrival Number",
  '' AS "Departure",
  COALESCE(b."departureLocation", '') AS "Departure Location",
  COALESCE(TO_CHAR(b."departureDateTime", 'DD/MM/YYYY'), '') AS "Departure Date",
  COALESCE(TO_CHAR(b."departureDateTime", 'HH24:MI'), '') AS "Departure Time",
  CASE UPPER(COALESCE(b."departureTransportMode", ''))
    WHEN 'AVION' THEN 'Flight'
    WHEN 'TREN' THEN 'Train'
    WHEN 'BARCO' THEN 'Ferry'
    WHEN 'BUS' THEN 'Bus'
    WHEN 'TRANSFER_OFICIAL' THEN 'Coach'
    WHEN 'AUTO' THEN 'Car'
    ELSE ''
  END AS "Departure Type",
  COALESCE(b."departureReference", '') AS "Departure Number",
  -- 119-132. Contacto de Emergencia
  '' AS "Emergency Contact",
  COALESCE(NULLIF(SPLIT_PART(TRIM(COALESCE(b."emergencyContactName", '')), ' ', 1), ''), '') AS "Emergency Contact - First Name",
  COALESCE(NULLIF(TRIM(SUBSTRING(TRIM(COALESCE(b."emergencyContactName", '')) FROM POSITION(' ' IN TRIM(COALESCE(b."emergencyContactName", ''))) + 1)), ''), '') AS "Emergency Contact - Surname",
  CASE
    WHEN LOWER(COALESCE(b."emergencyContactRelation", '')) ~ '(madre|padre|mamá|papá|mama|papa|parent)' THEN 'Parent'
    WHEN LOWER(COALESCE(b."emergencyContactRelation", '')) ~ '(espos|cónyuge|conyuge|pareja|partner)' THEN 'Partner'
    WHEN LOWER(COALESCE(b."emergencyContactRelation", '')) ~ '(herman|tí|tio|abuel|prim|sobrin|family|familia)' THEN 'Family'
    WHEN LOWER(COALESCE(b."emergencyContactRelation", '')) ~ '(amig|friend)' THEN 'Friend'
    WHEN NULLIF(TRIM(COALESCE(b."emergencyContactRelation", '')), '') IS NOT NULL THEN 'Other'
    ELSE ''
  END AS "Emergency Contact - Relationship",
  CASE
    WHEN LOWER(COALESCE(b."emergencyContactRelation", '')) ~ '(madre|padre|mamá|papá|mama|papa|parent|espos|cónyuge|conyuge|pareja|partner|herman|tí|tio|abuel|prim|sobrin|family|familia|amig|friend)' THEN ''
    ELSE COALESCE(b."emergencyContactRelation", '')
  END AS "Emergency Contact Relationship Other",
  COALESCE(NULLIF(TRIM(b."emergencyContactNationality"), ''), CASE WHEN NULLIF(TRIM(COALESCE(b."emergencyContactName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END) AS "Emergency Contact - Nationality",
  COALESCE(b."emergencyContactEmail", '') AS "Emergency Contact Email Address",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."emergencyContactPhone", '')), '') IS NULL THEN ''
    WHEN LEFT(TRIM(b."emergencyContactPhone"), 1) = '+' THEN REGEXP_REPLACE(TRIM(b."emergencyContactPhone"), '[^0-9+]', '', 'g')
    WHEN REGEXP_REPLACE(b."emergencyContactPhone", '[^0-9]', '', 'g') LIKE '56%' THEN '+' || REGEXP_REPLACE(b."emergencyContactPhone", '[^0-9]', '', 'g')
    WHEN LENGTH(REGEXP_REPLACE(b."emergencyContactPhone", '[^0-9]', '', 'g')) = 9 THEN '+56' || REGEXP_REPLACE(b."emergencyContactPhone", '[^0-9]', '', 'g')
    ELSE '+' || REGEXP_REPLACE(b."emergencyContactPhone", '[^0-9]', '', 'g')
  END AS "Emergency Contact - Phone Number",
  COALESCE(b."emergencyContactAddress", '') AS "Emergency Contact - Address 1",
  '' AS "Emergency Contact - Address 2",
  COALESCE(b."emergencyContactCommune", '') AS "Emergency Contact - City",
  '' AS "Emergency Contact - State",
  '' AS "Emergency Contact - Postcode",
  CASE WHEN NULLIF(TRIM(COALESCE(b."emergencyContactName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END AS "Emergency Contact - Country",
  -- 133-137. Dieta y Alergias generales
  '' AS "Health & Diet",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", b."dietaryRestrictions", '')), '') IS NULL
      OR LOWER(COALESCE(b."dietaryRestrictionsES", '')) ~ '^(ningun|no|n/a|sin restric)'
    THEN 'No'
    ELSE 'Yes'
  END AS "Has dietary requirements?",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", b."dietaryRestrictions", '')), '') IS NULL
      OR LOWER(COALESCE(b."dietaryRestrictionsES", '')) ~ '^(ningun|no|n/a|sin restric)'
    THEN 'No special diet'
    WHEN LOWER(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", '')) LIKE '%vegan%' THEN 'Vegan'
    WHEN LOWER(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", '')) LIKE '%vegetar%' THEN 'Vegetarian'
    WHEN LOWER(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", '')) LIKE '%halal%' THEN 'Halal'
    WHEN LOWER(COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", '')) LIKE '%kosher%' THEN 'Kosher'
    ELSE 'Other'
  END AS "Dietary requirements (special diet II)",
  COALESCE(b."dietaryRestrictionsEN", b."dietaryRestrictionsES", b."dietaryRestrictions", '') AS "Specify special diet (special diet III)",
  CASE
    WHEN b.allergies_json <> '{}'::jsonb
      OR COALESCE(b."hasDrugAllergies", false)
      OR COALESCE(b."hasSevereAllergies", false)
      OR NULLIF(TRIM(COALESCE(b."allergiesEN", b."allergiesES", '')), '') IS NOT NULL
    THEN 'Yes'
    ELSE 'No'
  END AS "Do you have any allergies?",
  -- 138-171. 17 Alérgenos WSJ + Severidad
  CASE WHEN b.allergies_json ? 'milk' THEN 'Yes' ELSE 'No' END AS "Allergy: Milk (Cows Milk)",
  CASE b.allergies_json ->> 'milk' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Milk",
  CASE WHEN b.allergies_json ? 'casein' THEN 'Yes' ELSE 'No' END AS "Allergy: Casein",
  CASE b.allergies_json ->> 'casein' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Casein",
  CASE WHEN b.allergies_json ? 'egg' THEN 'Yes' ELSE 'No' END AS "Allergy: Egg",
  CASE b.allergies_json ->> 'egg' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Egg",
  CASE WHEN b.allergies_json ? 'peanuts' THEN 'Yes' ELSE 'No' END AS "Allergy: Peanuts",
  CASE b.allergies_json ->> 'peanuts' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Peanuts",
  CASE WHEN b.allergies_json ? 'treeNuts' THEN 'Yes' ELSE 'No' END AS "Allergy: Tree Nuts",
  CASE b.allergies_json ->> 'treeNuts' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Tree Nuts",
  CASE WHEN b.allergies_json ? 'gluten' THEN 'Yes' ELSE 'No' END AS "Allergy: Cereals containing gluten",
  CASE b.allergies_json ->> 'gluten' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Gluten",
  CASE WHEN b.allergies_json ? 'soy' THEN 'Yes' ELSE 'No' END AS "Allergy: Soybeans",
  CASE b.allergies_json ->> 'soy' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Soybeans",
  CASE WHEN b.allergies_json ? 'lupin' THEN 'Yes' ELSE 'No' END AS "Allergy: Lupin",
  CASE b.allergies_json ->> 'lupin' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Lupin",
  CASE WHEN b.allergies_json ? 'mustard' THEN 'Yes' ELSE 'No' END AS "Allergy: Mustard",
  CASE b.allergies_json ->> 'mustard' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Mustard",
  CASE WHEN b.allergies_json ? 'crustaceans' THEN 'Yes' ELSE 'No' END AS "Allergy: Crustaceans",
  CASE b.allergies_json ->> 'crustaceans' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Crustaceans",
  CASE WHEN b.allergies_json ? 'sesame' THEN 'Yes' ELSE 'No' END AS "Allergy: Sesame",
  CASE b.allergies_json ->> 'sesame' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Sesame",
  CASE WHEN b.allergies_json ? 'molluscs' THEN 'Yes' ELSE 'No' END AS "Allergy: Molluscs",
  CASE b.allergies_json ->> 'molluscs' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Molluscs",
  CASE WHEN b.allergies_json ? 'sulphites' THEN 'Yes' ELSE 'No' END AS "Allergy: Sulphur Dioxide & Sulphites",
  CASE b.allergies_json ->> 'sulphites' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Sulphites",
  CASE WHEN b.allergies_json ? 'fruits' THEN 'Yes' ELSE 'No' END AS "Allergy: Fruit",
  CASE b.allergies_json ->> 'fruits' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Fruit",
  CASE WHEN b.allergies_json ? 'alliums' THEN 'Yes' ELSE 'No' END AS "Allergy: Alliums",
  CASE b.allergies_json ->> 'alliums' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Alliums",
  CASE WHEN b.allergies_json ? 'fish' THEN 'Yes' ELSE 'No' END AS "Allergy: Fish",
  CASE b.allergies_json ->> 'fish' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Fish",
  CASE WHEN b.allergies_json ? 'shellfish' THEN 'Yes' ELSE 'No' END AS "Allergy: Shellfish",
  CASE b.allergies_json ->> 'shellfish' WHEN 'Leve' THEN 'Mild response that can be self managed' WHEN 'Moderada' THEN 'Medium response & requires medical intervention' WHEN 'Grave' THEN 'Severe anaphylactic reaction (could result in death)' WHEN 'Anafilaxia' THEN 'Severe anaphylactic reaction (could result in death)' ELSE '' END AS "Severity: Shellfish",
  -- 172-183. Enfermedades crónicas, medicamentos, vacunas, sangre, equipo médico
  CASE WHEN COALESCE(b."hasChronicConditions", false) THEN 'Yes' ELSE 'No' END AS "Suffer from chronic diseases?",
  COALESCE(b."chronicConditionsEN", b."chronicConditionsES", '') AS "Specify chronic diseases",
  COALESCE(b."currentMedicationsEN", b."currentMedicationsES", '') AS "Regular medicines & dosage",
  CASE WHEN COALESCE(b."requiresColdChainMedication", false) THEN 'Yes' ELSE 'No' END AS "Medication needs refrigeration?",
  CASE WHEN COALESCE(b."hasReligiousHealthBeliefs", false) THEN 'Yes' ELSE 'No' END AS "Religious beliefs influencing health?",
  CASE WHEN b."tetanusVaccinated" IS TRUE THEN 'Yes' WHEN b."tetanusVaccinated" IS FALSE THEN 'No' ELSE '' END AS "Vaccinated with Tetanus?",
  COALESCE(b."tetanusLastDoseYear", '') AS "Tetanus Vaccination when",
  CASE WHEN b."diphtheriaVaccinated" IS TRUE THEN 'Yes' WHEN b."diphtheriaVaccinated" IS FALSE THEN 'No' ELSE '' END AS "Vaccinated against Diphteria?",
  COALESCE(b."diphtheriaLastDoseYear", '') AS "Diphteria Vaccination When",
  COALESCE(NULLIF(UPPER(TRIM(COALESCE(b."bloodType", ''))), 'DESCONOCIDO'), '') AS "What is your blood type?",
  CASE
    WHEN COALESCE(b."requiresBatteryCharging", false)
      OR COALESCE(b."requiresPermanentPower", false)
      OR COALESCE(b."requiresColdChainMedication", false)
      OR NULLIF(TRIM(COALESCE(b."devicesImplantsEN", b."devicesImplantsES", '')), '') IS NOT NULL
    THEN 'Yes'
    ELSE 'No'
  END AS "Special needs re medical equipment?",
  CONCAT_WS('; ',
    CASE WHEN COALESCE(b."requiresBatteryCharging", false) THEN 'I need battery charging for medical equipment or aids (e.g., Continuous positive airway (CPAP) machine user)' END,
    CASE WHEN COALESCE(b."requiresPermanentPower", false) THEN 'I need permanent electrical supply for medical equipment or aids' END,
    CASE WHEN COALESCE(b."requiresColdChainMedication", false) THEN 'I need refrigeration of medication' END,
    NULLIF(TRIM(COALESCE(b."devicesImplantsEN", b."devicesImplantsES", '')), '')
  ) AS "Specify medical equipment needs",
  -- 184-197. Movilidad, carpa grande y discapacidad no visible
  CASE WHEN COALESCE(b."hasMobilityLimitations", false) THEN 'Yes' ELSE 'No' END AS "Any mobility restrictions?",
  CASE WHEN COALESCE(b."usesWheelchair", false) THEN 'Yes' ELSE 'No' END AS "Using a Wheelchair?",
  '' AS "Wheelchair Manual or Electric?",
  CASE WHEN COALESCE(b."usesWalkingAid", false) THEN 'Yes' ELSE 'No' END AS "Using a Cane/Stick/Frame?",
  CASE WHEN COALESCE(b."hasOtherMobilityNeeds", false) THEN 'Yes' ELSE 'No' END AS "Other mobility needs?",
  '' AS "Further Mobility Needs",
  CASE WHEN COALESCE(b."requiresLargerTent", false) THEN 'Yes' ELSE 'No' END AS "Is a larger tent required?",
  CASE WHEN COALESCE(b."hasNonVisibleDisability", false) THEN 'Yes' ELSE 'No' END AS "Any non-visible disability?",
  CASE WHEN COALESCE(b."hasBlindness", false) THEN 'Yes' ELSE 'No' END AS "Blind or low-vision?",
  CASE WHEN COALESCE(b."hasSignificantVisualImpairment", false) THEN 'Yes' ELSE 'No' END AS "Other significant visual impairment?",
  CASE WHEN COALESCE(b."hasDeafness", false) OR COALESCE(b."hasSignificantHearingImpairment", false) THEN 'Yes' ELSE 'No' END AS "Hard of hearing or deaf?",
  CASE
    WHEN (b.comfort_json ? 'loudNoises' AND NOT (b.comfort_json ->> 'loudNoises')::boolean)
      OR (b.comfort_json ? 'flashingLights' AND NOT (b.comfort_json ->> 'flashingLights')::boolean)
      OR (b.comfort_json ? 'largeCrowds' AND NOT (b.comfort_json ->> 'largeCrowds')::boolean)
    THEN 'Yes'
    ELSE 'No'
  END AS "Struggle with noises/lights/crowds?",
  CASE
    WHEN COALESCE(b."hasNonVisibleDisability", false)
      OR NULLIF(TRIM(COALESCE(b."disabilityAdaptationsNote", '')), '') IS NOT NULL
    THEN 'Yes'
    ELSE 'No'
  END AS "Other non-visible disability?",
  COALESCE(b."disabilityAdaptationsNote", '') AS "Specify disability & adaptations needed"
FROM base b
ORDER BY
  CASE
    WHEN b."contingentRole" IN ('CMT', 'RESPONSABLE', 'Responsable de Patrulla') THEN 1
    WHEN b."contingentRole" = 'IST' THEN 2
    ELSE 3
  END,
  b."unitName" NULLS LAST,
  b."patrolName" NULLS LAST,
  b."lastName",
  b."firstName";
