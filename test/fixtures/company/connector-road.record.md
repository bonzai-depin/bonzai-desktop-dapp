# Connector road: recorded stand-in run

Written by `test/fixtures/company/connector-road.js` and compared with it at every run: a change in what the product
asks of a provider shows here as a diff. Generated values are written as stable words (`<event-1>`, `<instant-2>`,
`<credential>`); what stands is what the product's own code built.

Run against http://127.0.0.1:<port> (this machine only). No real provider or account was contacted, and every credential was made up for the run.
Requests received by the stand-ins: gmail 2, sendgrid 3, twilio 3, google_calendar 10.

## 1. A request arrives by mail

- Mail in the stand-in mailbox: "Panne climatisation salle serveur", from J. Durand <client@acme.example>, to depannage@froid.example.
- GET gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=in%3Ainbox+after%3A<instant>+before%3A<instant>+ → 200 (Bearer)
- GET gmail.googleapis.com/gmail/v1/users/me/messages/standin-msg-1?format=full → 200 (Bearer)
- Kept as an incoming document (channel email, mail rule: request).

## 2. It becomes a work order

- The reading of the message is given in this run (in the app the team's local model reads it).
- Proposed to the owner as a work order; opened on approval: OT-<year>-00002 · Panne climatisation salle serveur · Siège.

## 3. A slot and an acknowledgement are proposed

- Acknowledgement prepared for client@acme.example (restates the record only).
- Slot proposed: <instant-1>.
- Nothing is sent and nothing is booked until the owner approves.

## 4. The approved message goes out

- The owner approved the acknowledgement as prepared; the contract lets it go by email and SMS.
- POST api.sendgrid.com/v3/mail/send → 202 (Bearer, idempotency key)
- POST api.twilio.com/2010-04-01/Accounts/<twilio-account>/Messages.json → 201 (Basic, idempotency key)
- Outbox: email submitted, receipt standin-mail-1, marked stand-in; sms submitted, receipt <sms-1>, marked stand-in.

## 5. The calendar holds the visit

- The owner approved the slot; the work order is planned for <instant-1>.
- POST www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none → 200 (Bearer, idempotency key)
- Event: "OT-<year>-00002 · Panne climatisation salle serveur", Siège, 12 rue Bleue, Fort-de-France; nobody invited, nobody notified.
- Work order journal: calendar_held, marked stand-in.

## Afterwards (same run)

- The visit moved by a day: the event was patched (calendar_moved). The technician was named: patched (calendar_updated).
- A write the calendar refused (503) stayed on the hold as failed, was said in the brief, and was written on the next pass after the wait.
- A write whose answer was lost (500 after the calendar took it) ended as one event: the next insert got 409 and was followed by a patch.
- A cancelled visit was deleted from the calendar; a completed one stayed.
- With the instruction taken back, or the account disconnected, nothing more was asked of the calendar.
- A cancellation notice the providers refused (mail 401, SMS 429) stayed in the outbox as failed, each with its reason for the owner: "Le fournisseur a refusé la demande (HTTP 401). Vérifiez sa configuration." and "Le fournisseur limite les envois pour le moment (HTTP 429). Rien n’est parti : réessayez plus tard." Nothing was marked sent; the work order's journal has both attempts as not sent, with their cause, and no line saying the client was told; the next pass asked the providers nothing.
- A mail the provider took without answering (503) is kept as unknown: "Le fournisseur n’a pas confirmé l’envoi (HTTP 503). Vérifiez auprès de lui avant tout nouvel envoi." It was not sent a second time, and the journal has the attempt as not confirmed. The SMS of the same notice went out (201).
- A call built for a host that is not the connector's was refused before anything was sent (four hosts tried, and a send through the mailbox); none is below.

## Every request, in order, as the product built it

### 1. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-1>-<digest-1>
- Body:

```json
{
  "id": "<event-1>",
  "summary": "OT-<year>-00001 · Contrôle annuel",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME\nA. Martin",
  "start": {
    "dateTime": "<instant-2>"
  },
  "end": {
    "dateTime": "<instant-2+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-1>",
  "status": "confirmed",
  "summary": "OT-<year>-00001 · Contrôle annuel",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME\nA. Martin",
  "start": {
    "dateTime": "<instant-2>"
  },
  "end": {
    "dateTime": "<instant-2+1h>"
  }
}
```

### 2. GET https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=in%3Ainbox+after%3A<instant>+before%3A<instant>+

- Authorization: Bearer <credential>
- Body: none
- Answer: 200

```json
{
  "messages": [
    {
      "id": "standin-msg-1",
      "threadId": "standin-msg-1"
    }
  ],
  "resultSizeEstimate": 1
}
```

### 3. GET https://gmail.googleapis.com/gmail/v1/users/me/messages/standin-msg-1?format=full

- Authorization: Bearer <credential>
- Body: none
- Answer: 200

```json
{
  "id": "standin-msg-1",
  "threadId": "standin-msg-1",
  "labelIds": [
    "INBOX"
  ],
  "internalDate": "<instant>",
  "payload": {
    "mimeType": "multipart/alternative",
    "headers": [
      {
        "name": "Subject",
        "value": "Panne climatisation salle serveur"
      },
      {
        "name": "From",
        "value": "J. Durand <client@acme.example>"
      },
      {
        "name": "To",
        "value": "depannage@froid.example"
      }
    ],
    "parts": [
      {
        "mimeType": "text/plain",
        "filename": "",
        "body": {
          "size": 136,
          "data": "Qm9uam91ciwKTGEgY2xpbWF0aXNhdGlvbiBkZSBsYSBzYWxsZSBzZXJ2ZXVyIGR1IFNpw6hnZSBuZSBkw6ltYXJyZSBwbHVzIGRlcHVpcyBjZSBtYXRpbi4KTWVyY2kgZCdpbnRlcnZlbmlyIHJhcGlkZW1lbnQuCkouIER1cmFuZCwgQUNNRQ"
        }
      }
    ]
  }
}
```

### 4. POST https://api.sendgrid.com/v3/mail/send

- Authorization: Bearer <credential>
- Idempotency-Key: notification-<id-1>
- Body:

```json
{
  "personalizations": [
    {
      "to": [
        {
          "email": "client@acme.example"
        }
      ]
    }
  ],
  "from": {
    "email": "sav@froid.example"
  },
  "subject": "Prise en compte de votre demande OT-<year>-00002",
  "content": [
    {
      "type": "text/plain",
      "value": "Bonjour,\n\nNous confirmons la réception de votre demande OT-<year>-00002 (Panne climatisation salle serveur) pour le site Siège, reçue le <today>. Nous revenons vers vous pour vous communiquer la date d’intervention.\n\nCordialement,\nAtelier Froid"
    }
  ],
  "custom_args": {
    "bonzai_outbox_id": "<id-2>"
  }
}
```

- Answer: 202 (x-message-id: standin-mail-1)

### 5. POST https://api.twilio.com/2010-04-01/Accounts/<twilio-account>/Messages.json

- Authorization: Basic <credential>
- Idempotency-Key: notification-sms-<id-1>
- Body:

```text
To: +596696000001
From: +596596000000
Body: Bonjour,

Nous confirmons la réception de votre demande OT-<year>-00002 (Panne climatisation salle serveur) pour le site Siège, reçue le <today>. Nous revenons vers vous pour vous communiquer la date d’intervention.

Cordialement,
Atelier Froid
```

- Answer: 201

```json
{
  "sid": "<sms-1>",
  "status": "queued",
  "to": "+596696000001",
  "from": "+596596000000"
}
```

### 6. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-2>-<digest-2>
- Body:

```json
{
  "id": "<event-2>",
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-1>"
  },
  "end": {
    "dateTime": "<instant-1+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-2>",
  "status": "confirmed",
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-1>"
  },
  "end": {
    "dateTime": "<instant-1+1h>"
  }
}
```

### 7. PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/<event-2>?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-patch-<event-2>-<digest-3>
- Body:

```json
{
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-1+1d>"
  },
  "end": {
    "dateTime": "<instant-1+1d+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-2>",
  "status": "confirmed",
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-1+1d>"
  },
  "end": {
    "dateTime": "<instant-1+1d+1h>"
  }
}
```

### 8. PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/<event-2>?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-patch-<event-2>-<digest-4>
- Body:

```json
{
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME\nA. Martin",
  "start": {
    "dateTime": "<instant-1+1d>"
  },
  "end": {
    "dateTime": "<instant-1+1d+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-2>",
  "status": "confirmed",
  "summary": "OT-<year>-00002 · Panne climatisation salle serveur",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME\nA. Martin",
  "start": {
    "dateTime": "<instant-1+1d>"
  },
  "end": {
    "dateTime": "<instant-1+1d+1h>"
  }
}
```

### 9. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-3>-<digest-5>
- Body:

```json
{
  "id": "<event-3>",
  "summary": "OT-<year>-00003 · Fuite sur le groupe froid",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-3>"
  },
  "end": {
    "dateTime": "<instant-3+1h>"
  }
}
```

- Answer: 503

```json
{
  "error": {
    "code": 503,
    "message": "Stand-in refusal"
  },
  "message": "Stand-in refusal"
}
```

### 10. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-3>-<digest-5>
- Body:

```json
{
  "id": "<event-3>",
  "summary": "OT-<year>-00003 · Fuite sur le groupe froid",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-3>"
  },
  "end": {
    "dateTime": "<instant-3+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-3>",
  "status": "confirmed",
  "summary": "OT-<year>-00003 · Fuite sur le groupe froid",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-3>"
  },
  "end": {
    "dateTime": "<instant-3+1h>"
  }
}
```

### 11. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-4>-<digest-6>
- Body:

```json
{
  "id": "<event-4>",
  "summary": "OT-<year>-00004 · Bruit ventilation",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-4>"
  },
  "end": {
    "dateTime": "<instant-4+1h>"
  }
}
```

- Answer: 500

```json
{
  "error": {
    "code": 500,
    "message": "Stand-in lost answer"
  },
  "message": "Stand-in lost answer"
}
```

### 12. POST https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-insert-<event-4>-<digest-6>
- Body:

```json
{
  "id": "<event-4>",
  "summary": "OT-<year>-00004 · Bruit ventilation",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-4>"
  },
  "end": {
    "dateTime": "<instant-4+1h>"
  }
}
```

- Answer: 409

```json
{
  "error": {
    "code": 409,
    "message": "The requested identifier already exists."
  }
}
```

### 13. PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/<event-4>?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-patch-<event-4>-<digest-6>
- Body:

```json
{
  "summary": "OT-<year>-00004 · Bruit ventilation",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-4>"
  },
  "end": {
    "dateTime": "<instant-4+1h>"
  }
}
```

- Answer: 200

```json
{
  "kind": "calendar#event",
  "id": "<event-4>",
  "status": "confirmed",
  "summary": "OT-<year>-00004 · Bruit ventilation",
  "location": "Siège, 12 rue Bleue, Fort-de-France",
  "description": "ACME",
  "start": {
    "dateTime": "<instant-4>"
  },
  "end": {
    "dateTime": "<instant-4+1h>"
  }
}
```

### 14. DELETE https://www.googleapis.com/calendar/v3/calendars/primary/events/<event-4>?sendUpdates=none

- Authorization: Bearer <credential>
- Idempotency-Key: calendar-delete-<event-4>-release
- Body: none
- Answer: 204

### 15. POST https://api.sendgrid.com/v3/mail/send

- Authorization: Bearer <credential>
- Idempotency-Key: notification-<id-3>
- Body:

```json
{
  "personalizations": [
    {
      "to": [
        {
          "email": "client@acme.example"
        }
      ]
    }
  ],
  "from": {
    "email": "sav@froid.example"
  },
  "subject": "OT-<year>-00004 : intervention annulée",
  "content": [
    {
      "type": "text/plain",
      "value": "Votre intervention OT-<year>-00004 (Bruit ventilation, Siège) a été annulée."
    }
  ],
  "custom_args": {
    "bonzai_outbox_id": "<id-4>"
  }
}
```

- Answer: 401

```json
{
  "error": {
    "code": 401,
    "message": "Stand-in refusal"
  },
  "message": "Stand-in refusal"
}
```

### 16. POST https://api.twilio.com/2010-04-01/Accounts/<twilio-account>/Messages.json

- Authorization: Basic <credential>
- Idempotency-Key: notification-sms-<id-3>
- Body:

```text
To: +596696000001
From: +596596000000
Body: Votre intervention OT-<year>-00004 (Bruit ventilation, Siège) a été annulée.
```

- Answer: 429

```json
{
  "error": {
    "code": 429,
    "message": "Stand-in refusal"
  },
  "message": "Stand-in refusal"
}
```

### 17. POST https://api.sendgrid.com/v3/mail/send

- Authorization: Bearer <credential>
- Idempotency-Key: notification-<id-5>
- Body:

```json
{
  "personalizations": [
    {
      "to": [
        {
          "email": "client@acme.example"
        }
      ]
    }
  ],
  "from": {
    "email": "sav@froid.example"
  },
  "subject": "OT-<year>-00001 : intervention annulée",
  "content": [
    {
      "type": "text/plain",
      "value": "Votre intervention OT-<year>-00001 (Contrôle annuel, Siège) a été annulée."
    }
  ],
  "custom_args": {
    "bonzai_outbox_id": "<id-6>"
  }
}
```

- Answer: 503

```json
{
  "error": {
    "code": 503,
    "message": "Stand-in lost answer"
  },
  "message": "Stand-in lost answer"
}
```

### 18. POST https://api.twilio.com/2010-04-01/Accounts/<twilio-account>/Messages.json

- Authorization: Basic <credential>
- Idempotency-Key: notification-sms-<id-5>
- Body:

```text
To: +596696000001
From: +596596000000
Body: Votre intervention OT-<year>-00001 (Contrôle annuel, Siège) a été annulée.
```

- Answer: 201

```json
{
  "sid": "<sms-2>",
  "status": "queued",
  "to": "+596696000001",
  "from": "+596596000000"
}
```
