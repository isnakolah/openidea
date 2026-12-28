# shop-web

A small shop without dependencies, for trying the design book: `npm run dev`, then open the address it prints
(`PORT` picks another port than 4173).

| Page | What it is for |
| --- | --- |
| `/` | links that Find Screens follows; a sign-out link it must not follow |
| `/orders` | a table; `/orders?status=cancelled` is its empty state |
| `/orders/123` | the button "Refund ORD-123" opens the dialog "Refund an order" |
| `/login` | a password field that no step may fill |
| `/people` | a made-up mail address outside the domains for examples, so the capture leaves the page out |

All data is made up and stays the same, so two captures give the same files.
