-- ============================================================================
-- Exportación Bulk para Plataforma WSJ Polonia 2027 (Template-WSJ2026-pax.XLSX)
-- Ejecutar directamente en Supabase SQL Editor (luego "Download CSV")
-- Genera las 197 columnas exactas de la hoja "Import Data" para WSJ-2027
-- (excluye participantes en estado 'RETIRADO').
-- Incluye los 18 campos directos nuevos y los datos dinámicos de eventData.
-- ============================================================================

WITH base AS (
  SELECT
    p.*,
    COALESCE(p."eventData", '{}'::jsonb) AS event_data,
    '{"No tiene conocimientos":"NONE","Básico":"Basic","Conversacional":"Conversational","Competente":"Proficient","Fluido":"Fluent","Nativo":"Native"}'::jsonb AS mcer_map,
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
),
norm AS (
  SELECT
    b.*,
    CASE LOWER(TRIM(COALESCE(b."birthCountry", '')))
      WHEN '' THEN 'Chile'
      WHEN 'chile' THEN 'Chile'
      WHEN 'cl' THEN 'Chile'
      WHEN 'alemania' THEN 'Germany'
      WHEN 'argentina' THEN 'Argentina'
      WHEN 'bolivia' THEN 'Bolivia'
      WHEN 'brasil' THEN 'Brazil'
      WHEN 'brazil' THEN 'Brazil'
      WHEN 'colombia' THEN 'Colombia'
      WHEN 'el salvador' THEN 'El Salvador'
      WHEN 'españa' THEN 'Spain'
      WHEN 'espana' THEN 'Spain'
      WHEN 'estados unidos' THEN 'United States'
      WHEN 'méxico' THEN 'Mexico'
      WHEN 'mexico' THEN 'Mexico'
      WHEN 'perú' THEN 'Peru'
      WHEN 'peru' THEN 'Peru'
      WHEN 'reino unido (uk)' THEN 'United Kingdom'
      WHEN 'reino unido' THEN 'United Kingdom'
      WHEN 'suiza' THEN 'Switzerland'
      WHEN 'uruguay' THEN 'Uruguay'
      WHEN 'venezuela' THEN 'Venezuela'
      ELSE TRIM(b."birthCountry")
    END AS birth_country_en,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'guardianCommune', '')), '') AS gc_raw,
    NULLIF(TRIM(COALESCE(b."passportType", '')), '') AS td_raw,
    LOWER(TRIM(COALESCE(b.event_data ->> 'travelDocumentGender', ''))) AS td_gender_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'civilStatus', '')), '') AS civil_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'nationalityAtBirth', '')), '') AS nat_birth_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'otherNationalities', '')), '') AS other_nat_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'euFamilyMemberDetails', '')), '') AS eu_fam_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'euFamilyRelationship', '')), '') AS eu_rel_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'residencePermitDetails', '')), '') AS res_permit_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'schengenFirstEntryCountry', '')), '') AS schengen_entry_raw,
    NULLIF(TRIM(COALESCE(b.event_data ->> 'previousVisaStickerDetails', '')), '') AS visa_sticker_raw
  FROM base b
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
  CASE WHEN COALESCE(b."gdprAccepted", false) THEN 'Yes' ELSE 'No' END AS "Please agree to the GDPR agreement",
  -- 3-5. Contingent & Patrol
  'Chile' AS "Contingent Country  Name",
  'Chile - Asociación de Guías y Scouts de Chile' AS "Contingent NSO Name",
  COALESCE(NULLIF(TRIM(b."patrolCode"), ''), NULLIF(TRIM(b."patrolName"), ''), '') AS "Patrol ID",
  -- 6-12. Nombres y filiación
  TRIM(b."firstName") AS "First Name",
  TRIM(CONCAT_WS(' ', NULLIF(TRIM(b."lastName"), ''), NULLIF(TRIM(b."secondLastName"), ''))) AS "Last Name",
  '' AS "Surname at birth (former family name(s))",
  COALESCE(NULLIF(TRIM(b."chosenName"), ''), TRIM(b."firstName")) AS "Known as name",
  COALESCE(NULLIF(TRIM(b."motherFirstName"), ''), 'N/A') AS "Mother's First Name",
  COALESCE(NULLIF(TRIM(b."fatherFirstName"), ''), 'N/A') AS "Father's First Name",
  COALESCE(NULLIF(TRIM(b."motherLastName"), ''), NULLIF(TRIM(b."secondLastName"), ''), 'N/A') AS "Mother's surname at birth",
  -- 13-19. Nacimiento, género, nacionalidad, RUT
  COALESCE(TO_CHAR(b."birthDate", 'DD/MM/YYYY'), '') AS "Date of Birth (dd.mm.yyy) [dd/MM/yyyy]",
  COALESCE(NULLIF(TRIM(b."birthPlace"), ''), NULLIF(TRIM(b.event_data ->> 'visaBirthPlace'), ''), NULLIF(TRIM(b."city"), ''), NULLIF(TRIM(b."commune"), ''), 'Santiago') AS "Place of Birth",
  b.birth_country_en AS "Country of birth",
  CASE
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'femenin%' THEN 'Female'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'masculin%' THEN 'Male'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%binario%' THEN 'Other'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%no especificar%' THEN 'Prefer not to say'
    ELSE ''
  END AS "Gender (please select)",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."religion", '')), '') IS NULL THEN ''
    WHEN LOWER(TRIM(b."religion")) LIKE 'católic%' OR LOWER(TRIM(b."religion")) LIKE 'catolic%' THEN 'Catholic'
    WHEN LOWER(TRIM(b."religion")) = 'cristiana' THEN 'Christian'
    WHEN LOWER(TRIM(b."religion")) LIKE 'evang%' THEN 'Evangelical'
    WHEN LOWER(TRIM(b."religion")) LIKE 'jud%' THEN 'Jewish'
    WHEN LOWER(TRIM(b."religion")) LIKE 'musulm%' THEN 'Muslim'
    WHEN LOWER(TRIM(b."religion")) LIKE 'budist%' THEN 'Buddhist'
    WHEN LOWER(TRIM(b."religion")) LIKE 'agnóst%' OR LOWER(TRIM(b."religion")) LIKE 'agnost%' THEN 'Agnostic'
    WHEN LOWER(TRIM(b."religion")) = 'ateo' THEN 'Atheist'
    WHEN LOWER(TRIM(b."religion")) = 'ninguna' THEN 'None'
    WHEN LOWER(TRIM(b."religion")) LIKE 'noáj%' OR LOWER(TRIM(b."religion")) LIKE 'noaj%' THEN 'Noahide'
    WHEN LOWER(TRIM(b."religion")) = 'rastafari' THEN 'Rastafari'
    WHEN LOWER(TRIM(b."religion")) = 'libre pensador' THEN 'Free thinker'
    WHEN LOWER(TRIM(b."religion")) = 'teísta gnóstico' THEN 'Gnostic theist'
    WHEN LOWER(TRIM(b."religion")) IN ('teista', 'teísta') THEN 'Theist'
    WHEN LOWER(TRIM(b."religion")) = 'creyente en jesús' THEN 'Christian'
    ELSE TRIM(b."religion")
  END AS "Religion(s)",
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
  COALESCE(NULLIF(TRIM(b."postcode"), ''), '0') AS "Postcode",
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
  -- 32-48. Idiomas (Nativo, Inglés, Francés, Español, Árabe) desde eventData (con fallback)
  'Spanish' AS "What is your native language?",
  CASE COALESCE(b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'reading'), ''), NULLIF(TRIM(b."englishFluency"), '')), 'NONE')
    WHEN 'NONE' THEN 'Not reading'
    ELSE b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'reading'), ''), NULLIF(TRIM(b."englishFluency"), ''))
  END AS "English reading proficiency",
  CASE COALESCE(b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'writing'), ''), NULLIF(TRIM(b."englishFluency"), '')), 'NONE')
    WHEN 'NONE' THEN 'Not writing'
    ELSE b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'writing'), ''), NULLIF(TRIM(b."englishFluency"), ''))
  END AS "English writing proficiency",
  CASE COALESCE(b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'speaking'), ''), NULLIF(TRIM(b."englishFluency"), '')), 'NONE')
    WHEN 'NONE' THEN 'Not speaking'
    ELSE b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'speaking'), ''), NULLIF(TRIM(b."englishFluency"), ''))
  END AS "English speaking proficiency",
  CASE COALESCE(b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'listening'), ''), NULLIF(TRIM(b."englishFluency"), '')), 'NONE')
    WHEN 'NONE' THEN 'Not Listening'
    ELSE b.mcer_map ->> COALESCE(NULLIF(TRIM(b.event_data -> 'englishProficiency' ->> 'listening'), ''), NULLIF(TRIM(b."englishFluency"), ''))
  END AS "English listening proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'reading'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not reading'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'reading'), '')
  END AS "French reading proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'writing'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not writing'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'writing'), '')
  END AS "French writing proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'speaking'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not speaking'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'speaking'), '')
  END AS "French speaking proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'listening'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not listening'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'frenchProficiency' ->> 'listening'), '')
  END AS "French listening proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'reading'), ''), 'Native')
    WHEN 'NONE' THEN 'Not reading'
    ELSE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'reading'), ''), 'Native')
  END AS "Spanish reading proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'writing'), ''), 'Native')
    WHEN 'NONE' THEN 'Not writing'
    ELSE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'writing'), ''), 'Native')
  END AS "Spanish writing proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'speaking'), ''), 'Native')
    WHEN 'NONE' THEN 'Not speaking'
    ELSE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'speaking'), ''), 'Native')
  END AS "Spanish speaking proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'listening'), ''), 'Native')
    WHEN 'NONE' THEN 'Not listening'
    ELSE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'spanishProficiency' ->> 'listening'), ''), 'Native')
  END AS "Spanish listening proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'reading'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not reading'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'reading'), '')
  END AS "Arabic reading proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'writing'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not writing'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'writing'), '')
  END AS "Arabic writing proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'speaking'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not speaking'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'speaking'), '')
  END AS "Arabic speaking proficiency",
  CASE COALESCE(b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'listening'), ''), 'NONE')
    WHEN 'NONE' THEN 'Not listening'
    ELSE b.mcer_map ->> NULLIF(TRIM(b.event_data -> 'arabicProficiency' ->> 'listening'), '')
  END AS "Arabic listening proficiency",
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
    ELSE
      CASE
        WHEN LOWER(COALESCE(b."gender", '')) LIKE 'femenin%' THEN 'M (96-104cm)'
        ELSE 'L (104-112cm)'
      END
  END AS "T-Shirt Size WSJ",
  'No' AS "Pre-selected IST for Contingent Pavilions",
  'No' AS "Pre-selected IST for Food Houses",
  '' AS "Car registration number (number plate)",
  -- 61-74. Apoderado / Tutor Legal (enriquecido con eventData)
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
  CASE LOWER(TRIM(COALESCE(b.event_data ->> 'guardianNationality', '')))
    WHEN 'chilena' THEN 'Chile'
    WHEN 'chile' THEN 'Chile'
    WHEN 'alemana' THEN 'Germany'
    WHEN 'argentina' THEN 'Argentina'
    WHEN 'boliviana' THEN 'Bolivia'
    WHEN 'boliviano' THEN 'Bolivia'
    WHEN 'chilena y española' THEN 'Chile / Spain'
    WHEN 'colombiana' THEN 'Colombia'
    WHEN 'ecuatoriana' THEN 'Ecuador'
    WHEN 'española' THEN 'Spain'
    WHEN 'italiana' THEN 'Italy'
    WHEN 'peruana' THEN 'Peru'
    WHEN 'venezolana' THEN 'Venezuela'
    WHEN '' THEN CASE WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END
    ELSE TRIM(b.event_data ->> 'guardianNationality')
  END AS "Guardian - Nationality",
  COALESCE(b."guardianEmail", '') AS "Guardian - Email address",
  CASE
    WHEN NULLIF(TRIM(COALESCE(b."guardianPhone", '')), '') IS NULL THEN ''
    WHEN LEFT(TRIM(b."guardianPhone"), 1) = '+' THEN REGEXP_REPLACE(TRIM(b."guardianPhone"), '[^0-9+]', '', 'g')
    WHEN REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g') LIKE '56%' THEN '+' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
    WHEN LENGTH(REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')) = 9 THEN '+56' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
    ELSE '+' || REGEXP_REPLACE(b."guardianPhone", '[^0-9]', '', 'g')
  END AS "Guardian - Phone number",
  CASE
    WHEN LOWER(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', ''))) IN ('español', 'espanol', 'spanish') THEN 'Spanish'
    WHEN LOWER(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', ''))) IN ('inglés', 'ingles', 'english') THEN 'English'
    WHEN LOWER(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', ''))) LIKE '%ingl%' AND LOWER(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', ''))) LIKE '%espa%' THEN 'Spanish'
    WHEN LOWER(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', ''))) LIKE 'me es indiferente%' THEN 'Spanish'
    WHEN NULLIF(TRIM(COALESCE(b.event_data ->> 'guardianLanguage', '')), '') IS NOT NULL THEN TRIM(b.event_data ->> 'guardianLanguage')
    WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Spanish'
    ELSE ''
  END AS "Guardian - Language",
  COALESCE(NULLIF(TRIM(b.event_data ->> 'guardianAddress'), ''), NULLIF(TRIM(b."address"), ''), '') AS "Guardian - Home address 1",
  '' AS "Guardian - Home address 2",
  COALESCE(
    NULLIF(TRIM(SPLIT_PART(b.gc_raw, ' - ', 1)), ''),
    NULLIF(TRIM(b."city"), ''),
    NULLIF(TRIM(b."commune"), ''),
    ''
  ) AS "Guardian - City",
  COALESCE(
    NULLIF(TRIM(SPLIT_PART(b.gc_raw, ' - ', 3)), ''),
    NULLIF(TRIM(SPLIT_PART(b.gc_raw, ' - ', 2)), ''),
    NULLIF(TRIM(b."commune"), ''),
    NULLIF(TRIM(b."scoutZone"), ''),
    ''
  ) AS "Guardian - State",
  '' AS "Guardian - Postcode",
  CASE WHEN NULLIF(TRIM(COALESCE(b."guardianName", '')), '') IS NOT NULL THEN 'Chile' ELSE '' END AS "Guardian - Country",
  -- 75-81. Documento de viaje y Visa
  CASE
    WHEN b.td_raw IN ('Ordinario', 'Pasaporte ordinario') THEN 'Ordinary passport'
    WHEN b.td_raw IN ('Diplomático', 'Pasaporte diplomático') THEN 'Diplomatic passport'
    WHEN b.td_raw IN ('Servicio', 'Pasaporte de servicio') THEN 'Service passport'
    WHEN b.td_raw IN ('Oficial', 'Pasaporte oficial') THEN 'Official passport'
    WHEN b.td_raw = 'Pasaporte especial' THEN 'Special passport'
    WHEN b.td_raw IN ('Emergencia', 'Otro', 'Cédula de identidad') THEN 'Other'
    WHEN b.td_raw IS NOT NULL AND LOWER(b.td_raw) ~ '(no tengo|a[uú]n no|todav[ií]a no|tr[aá]mite|pendiente|omitir|no lo tengo)'
      THEN CASE
        WHEN NULLIF(TRIM(COALESCE(b."passportNumber", '')), '') IS NOT NULL
             AND LOWER(TRIM(b."passportNumber")) !~ '(no lo tiene|no tengo|en tramite|en trámite|pendiente)'
          THEN 'Ordinary passport'
        ELSE ''
      END
    WHEN b.td_raw IS NOT NULL THEN 'Other'
    WHEN NULLIF(TRIM(COALESCE(b."passportNumber", '')), '') IS NOT NULL
         AND LOWER(TRIM(b."passportNumber")) !~ '(no lo tiene|no tengo|en tramite|en trámite|pendiente)'
      THEN 'Ordinary passport'
    ELSE ''
  END AS "Travel Document Type",
  CASE
    WHEN b.td_raw = 'Emergencia' THEN 'Emergency passport'
    WHEN b.td_raw = 'Cédula de identidad' THEN 'National ID card (Cédula de identidad)'
    WHEN b.td_raw IS NOT NULL
         AND b.td_raw NOT IN ('Ordinario', 'Diplomático', 'Servicio', 'Oficial', 'Emergencia', 'Otro', 'Pasaporte ordinario', 'Pasaporte diplomático', 'Pasaporte de servicio', 'Pasaporte oficial', 'Pasaporte especial')
         AND LOWER(b.td_raw) !~ '(no tengo|a[uú]n no|todav[ií]a no|tr[aá]mite|pendiente|omitir|no lo tengo)'
      THEN b.td_raw
    ELSE ''
  END AS "Travel Doc Other",
  COALESCE(b."passportNumber", '') AS "Travel Document Number",
  COALESCE(TO_CHAR(b."passportIssuedAt", 'DD/MM/YYYY'), '') AS "Travel Document Date of Issue",
  COALESCE(TO_CHAR(b."passportExpiresAt", 'DD/MM/YYYY'), '') AS "Travel Document Expiration Date",
  COALESCE(
    NULLIF(TRIM(b."passportCountry"), ''),
    CASE
      WHEN NULLIF(TRIM(COALESCE(b."passportNumber", '')), '') IS NOT NULL
           AND LOWER(TRIM(b."passportNumber")) !~ '(no lo tiene|no tengo|en tramite|en trámite|pendiente)'
        THEN 'Chile'
      ELSE ''
    END
  ) AS "Travel Document Issued By (Country)",
  CASE COALESCE(b.event_data ->> 'schengenAuthorization', '')
    WHEN 'Necesito solicitar una visa Schengen' THEN 'Yes, I need a visa'
    WHEN 'Ya cuento con una visa Schengen vigente' THEN 'No, I already have a valid visa'
    ELSE 'No, I do not need a visa'
  END AS "Do you need a Visa to enter Poland?",
  -- 82-105. Visa Information (eventData para solicitantes/titulares de visa + datos base)
  '' AS "Visa Information",
  COALESCE(NULLIF(TRIM(b.event_data ->> 'visaBirthPlace'), ''), NULLIF(TRIM(b."birthPlace"), ''), NULLIF(TRIM(b."city"), ''), NULLIF(TRIM(b."commune"), ''), 'Santiago') AS "Place of Birth (town/city)",
  b.birth_country_en AS "Country of Birth",
  CASE
    WHEN b.nat_birth_raw IS NULL OR LOWER(b.nat_birth_raw) ~ '^(no|na|n/a|lo mismo)$' THEN ''
    WHEN LOWER(b.nat_birth_raw) IN ('chile', 'chilena') THEN 'Chile'
    WHEN LOWER(b.nat_birth_raw) IN ('bolivia', 'boliviano', 'boliviana') THEN 'Bolivia'
    WHEN LOWER(b.nat_birth_raw) IN ('venezuela', 'venezolano', 'venezolana') THEN 'Venezuela'
    ELSE b.nat_birth_raw
  END AS "Nationality at birth if different",
  COALESCE(
    NULLIF(TRIM(b."secondNationality"), ''),
    CASE
      WHEN b.other_nat_raw IS NULL OR LOWER(b.other_nat_raw) ~ '^(no|na|n/a)$' THEN NULL
      ELSE b.other_nat_raw
    END,
    ''
  ) AS "Other / Further nationalities",
  CASE
    WHEN b.td_gender_raw LIKE 'femenin%' THEN 'Female'
    WHEN b.td_gender_raw LIKE 'masculin%' THEN 'Male'
    WHEN b.td_gender_raw = 'x' THEN 'X'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'femenin%' THEN 'Female'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE 'masculin%' THEN 'Male'
    WHEN LOWER(COALESCE(b."gender", '')) LIKE '%binario%' THEN 'X'
    ELSE ''
  END AS "Gender as in the travel document",
  CASE
    WHEN b.civil_raw IS NULL THEN ''
    WHEN LOWER(b.civil_raw) LIKE 'solter%' THEN 'Single'
    WHEN LOWER(b.civil_raw) LIKE 'casad%' THEN 'Married'
    WHEN LOWER(b.civil_raw) LIKE 'divorciad%' THEN 'Divorced'
    WHEN LOWER(b.civil_raw) LIKE 'viud%' THEN 'Widowed'
    WHEN LOWER(b.civil_raw) LIKE 'unión civil%' OR LOWER(b.civil_raw) LIKE 'union civil%' THEN 'Civil union'
    ELSE 'Other'
  END AS "Civil Status",
  CASE
    WHEN b.civil_raw IS NULL THEN ''
    WHEN LOWER(b.civil_raw) ~ '^(solter|casad|divorciad|viud|uni[oó]n civil)' THEN ''
    ELSE b.civil_raw
  END AS "Civil Status Other",
  CASE LOWER(TRIM(COALESCE(b.event_data ->> 'isCurrentStudent', '')))
    WHEN 'sí' THEN 'Yes'
    WHEN 'si' THEN 'Yes'
    WHEN 'yes' THEN 'Yes'
    WHEN 'no' THEN 'No'
    ELSE ''
  END AS "Current student status",
  CASE
    WHEN b.eu_fam_raw IS NULL THEN ''
    WHEN LOWER(b.eu_fam_raw) ~ '^(no|na|n/a)$' THEN 'No'
    ELSE b.eu_fam_raw
  END AS "Family member CH or EU/EEA?",
  COALESCE(NULLIF(TRIM(b.event_data ->> 'employerOrSchoolInfo'), ''), '') AS "Employer/School info",
  '' AS "Employer/School address 1",
  '' AS "Employer/School address 2",
  '' AS "Employer/School City",
  '' AS "Employer/School Postcode",
  '' AS "Employer/School State",
  '' AS "Employer/School Country",
  CASE
    WHEN b.eu_rel_raw IS NULL OR LOWER(b.eu_rel_raw) LIKE 'no tengo%' THEN ''
    ELSE b.eu_rel_raw
  END AS "Family relationship EU/EEA/CH (II)",
  '' AS "Family relationship EU/EEA/CH (III)",
  CASE LOWER(TRIM(COALESCE(b.event_data ->> 'residesOutsideNationality', '')))
    WHEN 'sí' THEN 'Yes'
    WHEN 'si' THEN 'Yes'
    WHEN 'yes' THEN 'Yes'
    WHEN 'no' THEN 'No'
    ELSE ''
  END AS "Residence other than nationality",
  CASE
    WHEN b.res_permit_raw IS NULL OR LOWER(b.res_permit_raw) ~ '^(no|na|n/a)$' THEN ''
    ELSE b.res_permit_raw
  END AS "If residence other than nationality",
  CASE
    WHEN b.schengen_entry_raw IS NULL OR LOWER(b.schengen_entry_raw) ~ '^(no|na|n/a|chile)$' THEN ''
    WHEN LOWER(b.schengen_entry_raw) IN ('españa', 'espana') THEN 'Spain'
    WHEN LOWER(b.schengen_entry_raw) = 'francia' THEN 'France'
    WHEN LOWER(b.schengen_entry_raw) = 'polonia' THEN 'Poland'
    ELSE b.schengen_entry_raw
  END AS "Schengen Member State of first entry",
  CASE LOWER(TRIM(COALESCE(b.event_data ->> 'previousSchengenFingerprints', '')))
    WHEN 'sí' THEN 'Yes'
    WHEN 'si' THEN 'Yes'
    WHEN 'yes' THEN 'Yes'
    WHEN 'no' THEN 'No'
    ELSE ''
  END AS "Fingerprints collected previously?",
  CASE
    WHEN b.visa_sticker_raw IS NULL OR LOWER(b.visa_sticker_raw) ~ '^(no|na|n/a)$' THEN ''
    ELSE b.visa_sticker_raw
  END AS "Fingerprints date & visa sticker",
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
FROM norm b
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
