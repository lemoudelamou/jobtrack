import { NextResponse } from "next/server";

import { getValidSession } from "@/lib/auth/session";
import { deleteAccount } from "@/lib/mail/accounts";
import { badRequest, notFound, unauthorized, withErrorHandling } from "@/lib/api/server";

/** DELETE /api/mail/accounts/:id — disconnect one mailbox (Gmail or Outlook). */
export const DELETE = withErrorHandling(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    const session = await getValidSession();
    if (!session?.user?.id) return unauthorized();

    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return badRequest("Invalid account.");

    if (!(await deleteAccount(session.user.id, id))) return notFound("That mailbox isn't connected.");
    return NextResponse.json({ ok: true });
});
