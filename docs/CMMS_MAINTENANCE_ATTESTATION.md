# GMAO : attestation d’entretien tous les deux ans (France)

Référence d’ingénierie. Pour chaque équipement de 4 à 70 kW, l’application lit dans les
interventions préventives terminées le dernier entretien, calcule l’échéance du suivant et
prépare l’attestation à remettre au commanditaire. Le résultat est une **préparation** : une
page A4, à compléter, relire et signer par la personne qui a fait la visite. L’application
n’envoie rien et ne déclare rien.

## Ce qui a été lu, et quand

Lu le 12 décembre 2026 :

| Point | Source | Constat |
| --- | --- | --- |
| Contenu de l’attestation | Arrêté du 24 juillet 2020 relatif à l’entretien des systèmes thermodynamiques dont la puissance nominale est comprise entre 4 kW et 70 kW (NOR TRER2014735A), annexe 3, tel que reproduit par l’[Ineris (AIDA)](https://aida.ineris.fr/reglementation/arrete-240720-relatif-a-lentretien-systemes-thermodynamiques-dont-puissance-nominale) | Treize éléments « a minima », repris ci-dessous dans l’ordre du texte |
| État du texte | Même page | Indiqué « en vigueur », modifié par l’arrêté du 21 novembre 2022 (annexes 1 et 2) |
| Une attestation par système | Annexe 3 | Dans un bâtiment équipé de plusieurs systèmes, une attestation par système entretenu |
| Remise | Annexe 3 | L’original est remis au commanditaire, éventuellement sous forme dématérialisée |
| Copie | Annexe 3 | La personne ayant fait l’entretien peut en conserver une copie deux ans |
| Signature | Annexe 3 | Seule signature citée : celle de la personne ayant effectué la visite |

**Non lu dans le texte officiel** : la périodicité de deux ans, le délai de quinze jours pour
remettre l’attestation et le caractère inclusif des bornes 4 kW et 70 kW. Ils relèvent du code
de l’environnement (décret n° 2020-912 du 28 juillet 2020), que Légifrance n’a pas servi à une
lecture automatisée. L’application reprend ces trois règles telles que les citent
[TEAM_OUTCOMES.md](TEAM_OUTCOMES.md) et les fiches professionnelles ; elles sont à confirmer
sur Légifrance. La page de l’Ineris n’affiche pas de date de consolidation. Les annexes 1
(points à vérifier, mesures) et 2 (conseils) n’ont pas été reprises point par point.

Avant de s’en servir, le responsable compare donc la page au texte officiel ou au modèle de
son organisation professionnelle.

## Ce que porte la page

| Élément de l’annexe 3 | Sur la page |
| --- | --- |
| 1. Nom et adresse du commanditaire | Le client du site et son adresse ; ligne vide si le site n’a pas de client |
| 2. Adresse de l’installation et local | Le site, son adresse et sa commune ; le bâtiment et l’emplacement de l’équipement, ligne vide sinon |
| 3. Marque, modèle, énergie, numéro de série, date de mise en service, puissance | Marque, modèle, numéro de série et puissance depuis la fiche de l’équipement ; **énergie** et **date de mise en service** toujours vides : la fiche ne les contient pas |
| 4. Date du dernier entretien, si disponible | La précédente intervention préventive terminée du même équipement, sinon « Aucun au dossier » |
| 5. Nom et coordonnées de la personne ayant fait l’entretien | L’entreprise saisie par le responsable (raison sociale, adresse, SIRET) |
| 6. Date de la visite | Le jour où l’intervention a été terminée, à l’heure du site, et son numéro |
| 7. Nom et signature | Le technicien de l’intervention, et un cadre pour signer |
| 8. Points vérifiés | Cadre vide |
| 9. Instruments de mesure | Cadre vide |
| 10. Résultats des mesures | Cadre vide |
| 11. Défauts constatés | Cadre vide |
| 12. Actions menées | Cadre vide |
| 13. Conseils | Cadre vide |

Le compte rendu enregistré pour l’intervention est recopié au-dessus des cadres, pour aider à
les remplir. Un élément que le dossier ne contient pas reste une ligne ou un cadre vide : il
n’est jamais remplacé par une valeur supposée. La page indique aussi l’échéance du prochain
entretien, qui n’est pas demandée par l’annexe.

## Règles

- Compte comme entretien une intervention **préventive**, **terminée**, rattachée à un
  équipement. Une intervention ouverte, annulée, corrective ou sans équipement ne compte pas.
- Le jour retenu est celui du site (`sitesZone`) : une visite close à 23 h 30 appartient à ce
  jour-là, quelle que soit l’heure de l’ordinateur.
- Échéance du prochain entretien : 24 mois après le dernier, jour pour jour. Elle est signalée
  une fois dépassée.
- Un équipement sans entretien terminé au dossier est nommé comme tel. Il n’a ni date ni
  échéance, et aucune attestation ne peut être préparée pour lui.
- Un équipement de moins de 4 kW ou de plus de 70 kW n’est pas listé. Un équipement **sans
  puissance renseignée** est listé à part, dans un groupe fermé par défaut : l’application ne
  conclut ni qu’il relève de la règle, ni qu’il y échappe.
- La fiche d’un équipement ne dit pas s’il est thermodynamique. La liste l’écrit : au
  responsable de laisser de côté ce que la règle ne concerne pas, une chaudière par exemple.
- Chaque ligne dit si une attestation a été préparée ici pour cet entretien (date et nom), ou
  la date limite de remise (15 jours après la visite).
- Préparer une attestation exige un nom. C’est noté au journal (`gmao.attestationPrepared`,
  avec l’équipement et l’intervention). Rien d’autre n’est écrit, rien n’est mis en file
  d’envoi. Le PDF est fabriqué sur l’ordinateur du responsable, sans ressource distante.
- La page tient sur une feuille A4 dans les sept langues de l’application.

## Non couvert

- Les chaudières et les systèmes de plus de 70 kW, qui relèvent d’autres règles.
- La date limite du premier entretien des installations existantes.
- La saisie structurée des points vérifiés et des mesures : le technicien les écrit sur la page.
- L’énergie et la date de mise en service de l’équipement, absentes de sa fiche.

## Code et tests

- `src/shared/maintenanceAttestation.js` : échéances, périmètre de puissance, page à imprimer.
- `src/main/db/repos/gmaoAttestations.js` : lecture des dossiers de l’équipe, journal.
- `src/components/company/CompanyMaintenanceAttestations.vue` : la liste et la préparation.
- `test/maintenance-attestation.test.mjs`, `test/fixtures/company/maintenance-attestations.js`,
  `test/maintenance-attestations.browser.test.mjs`.
