/** Request files for the tests of the file model: as the app writes them, by hand, and hostile. */

export const FLOW = `# @flow Ship an order
# @as Noor
import ../auth.http

### Create order
# @name createOrder
# @needs signIn
POST {{host}}/api/v1/orders
Content-Type: application/json
# by hand
Authorization: Bearer {{memberToken}}

{ "title": "CRT-733", "count": 2 }

> {%
client.test("Status is 201", function () {
  client.assert(response.status === 201);
});
client.global.set("orderId", response.body.id);
// kept: the warehouse needs it
if (response.body.items.some((i) => i.late)) client.log("late");
%}

### Read it back
# a comment above
GET {{host}}/api/v1/orders/{{orderId}}
  ?expand=items
  &page=1

> {%
  client.test("title", () => client.assert(response.body.title === "CRT-733"));
%}
>> ./last.json

### Clean up
DELETE {{host}}/api/v1/orders/{{orderId}}
`;

export const PLAIN = `@host = https://orders.example.test

# Requests for the warehouse

# @name ping
GET {{host}}/ping HTTP/1.1
Accept:application/json


###
https://orders.example.test/orders
###   Spaced   title${"  "}
// a comment
@size = 3
POST   {{host}}/orders?size={{size}}
Content-Type : text/plain
X-Empty:

first line

   second line, after a blank one
< ./more.txt

###
`;

export const HOSTILE: Record<string, string> = {
  flow: FLOW,
  plain: PLAIN,
  "windows line ends": FLOW.replace(/\n/g, "\r\n"),
  "byte-order mark": `\uFEFF${FLOW}`,
  "byte-order mark, windows": `\uFEFF${PLAIN.replace(/\n/g, "\r\n")}`,
  "no line break at the end": FLOW.trimEnd(),
  "many blank lines at the end": `${FLOW}\n\n\n`,
  "unfinished request": `### Clean up\nDELETE\n\n### Read\nGET /orders\n`,
  "two of one name": `### A\n# @name a\nGET /a\n\n### A\n# @name a\nGET /a\n\n### B\n# @needs a\nGET /b\n`,
  "body like a separator": `### A\nPOST /a\nContent-Type: text/plain\n\n## no separator\n --- ###\n#### one after all\nGET /b\n`,
  "script on one line": `### A\nPOST /a\n\n{"a": 1}\n> {% client.global.set("x", response.body.id); %}\n\n### B\nGET /{{x}}\n`,
  "body between scripts": `POST /a\n\none\n> {% client.log("1"); %}\ntwo\n> {%\nclient.log("2");\n%}\nthree`,
  "scripts before": `### A\n< {%\n  request.variables.set("t", "GET /no");\n%}\n# @name a\nPOST /a\n\n{{t}}\n`,
  "run lines": `run ./setup.http\n\n### Then\nrun #login (@user=noor)\nGET /a\n\n###\nGET /b\n`,
  "tabs and spaces": "###\tTabs\n\t# @name\ttabs\nGET\t/a\n\t?b=1\nX-A:\t1\t\n\n\t{\t}\t\n",
  "other letters": `### 注文を作る 🚚\n# @name 作る\nPOST {{host}}/заказы?q=é\nX-Név: ő\n\n{"題": "🚚🚚", "n": "ñ"}\n\n> {%\nclient.test("題", () => client.assert(response.body["題"] === "🚚🚚"));\n%}\n\n### 次\nGET /b\n`,
  "very long line": `### Long\nPOST /a\n\n{"a": "${"x".repeat(200_000)}"}\n\n### Next\nGET /b\n`,
  "script never closed": `### A\nGET /a\n\n> {%\nclient.log("a");\n\n### B\nGET /b\n`,
};
