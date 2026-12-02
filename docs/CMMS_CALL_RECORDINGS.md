# GMAO : messages vocaux et enregistrements d’appel

Référence d’ingénierie. Un message vocal ou un enregistrement d’appel qui arrive comme fichier
sonore (pièce jointe d’un email de la boîte connectée, ou fichier déposé dans l’import) attend
qu’une personne l’écoute. Ce que cette personne écrit est ensuite analysé comme n’importe quel
message et aboutit à des propositions que le responsable relit.

## Ce que l’application ne fait pas

- **Aucune transcription automatique.** L’application n’embarque aucune reconnaissance vocale :
  le service local ne sait que produire de la voix, pas la lire. Rien n’est donc présenté comme
  « transcrit » par la machine. Le jour où un modèle de parole local existera, il remplira la même
  étape, avec `method` autre que `person`.
- **Aucun envoi du son à un service extérieur.** Le fichier reste dans le stockage local.
- **Aucun agent vocal qui décroche.** Répondre au téléphone en direct est une décision produit
  ouverte, pas une fonction.

## Parcours

1. `importIntakeFile` reconnaît un enregistrement à son extension seule
   (`src/shared/callRecording.js` : mp3, wav, m4a, aac, ogg, oga, opus, flac, amr, wma). Les
   conteneurs qui peuvent porter de la vidéo (mp4, webm, 3gp) ne sont pas devinés.
2. `companyIntake.ingest` avec `recording: true` exige un fichier sonore enregistré, et place la
   source à relire avec `metadata.recording.state = "to_hear"`. Elle n’est jamais proposée à
   l’analyse de l’équipe : il n’y a rien à y lire. L’email qui la portait est lu comme d’habitude
   et reste lié (`parentId`).
3. Le point du jour la porte parmi les décisions (`recordings_to_hear`), et non parmi les
   documents illisibles : un message vocal peut être une panne.
4. Dans l’import, le responsable écoute le fichier (lecteur du navigateur ; amr et wma ne s’y
   lisent pas, l’écran le dit et le fichier original reste téléchargeable), puis :
   - écrit ce que dit l’enregistrement, avec son nom : `companyIntake.hearRecording` remplace le
     texte de la source par ces mots (en-tête : nom du fichier, expéditeur connu de la boîte, nom
     de la personne) et la remet en file pour l’analyse ordinaire ;
   - ou indique qu’il n’y a rien à en faire : la source est close avec son nom.
5. Écouter ne crée rien. Les propositions tirées du texte suivent les règles habituelles de
   l’import (preuve dans le texte, relecture, consignes permanentes).

`hearRecording` n’est pas une action d’agent : seules trois lectures de l’import le sont
(`src/services/company/operationalActions.js`). Chaque étape est tracée (`intake.process` :
`to_hear`, `heard`, `heard_nothing`).

## Limites connues

- Sans modèle de langage en marche, le texte écrit attend l’analyse comme le ferait un email.
- Le numéro de l’appelant n’est pas extrait de l’email du fournisseur de téléphonie : leurs
  formats ne sont pas normalisés et aucun n’a été vérifié.
- 30 Mo par fichier, comme pour toute pièce jointe.

## Tests

`test/call-recording.test.mjs`, `test/fixtures/company/call-recordings.js`
(par `test/maintenance-register.test.mjs`).
