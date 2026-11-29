"use client";

import { useState, useTransition } from "react";
import { CopyIcon, EyeIcon, EyeOffIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";

import { resetStudentPasswordAction } from "@/lib/actions/students";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  studentId: string;
  studentNumber: number;
  cnic: string | null;
  whatsapp: string | null;
  password: string | null;
};

export function StudentCredentialsCard({ studentId, studentNumber, cnic, whatsapp, password }: Props) {
  const [isPending, startTransition] = useTransition();
  const [showPassword, setShowPassword] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [nextPassword, setNextPassword] = useState("");
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy");
    }
  }

  function onReset() {
    startTransition(async () => {
      const result = await resetStudentPasswordAction({
        id: studentId,
        password: nextPassword.trim() || undefined,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setRevealedPassword(result.data.password);
      setNextPassword("");
      setResetOpen(false);
      setShowPassword(true);
      toast.success("Password reset. Share the new password with the student.");
    });
  }

  const currentPassword = revealedPassword ?? password;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRoundIcon className="size-4" />
          Login credentials
        </CardTitle>
        <CardDescription>
          Student can sign in using Student ID, CNIC/B-Form, or WhatsApp number with their password.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <CredentialRow label="Student ID (login)" value={String(studentNumber)} onCopy={() => copy(String(studentNumber), "Student ID")} />
          <CredentialRow label="CNIC / B-Form (login)" value={cnic || "—"} onCopy={cnic ? () => copy(cnic, "CNIC/B-Form") : undefined} />
          <CredentialRow label="WhatsApp (login)" value={whatsapp || "—"} onCopy={whatsapp ? () => copy(whatsapp, "WhatsApp number") : undefined} />
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Password</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 rounded-md border bg-muted/30 px-2 py-1.5 font-mono text-xs">
                {currentPassword ? (showPassword ? currentPassword : "••••••••") : "Not saved — reset to create one"}
              </code>
              {currentPassword && (
                <>
                  <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => copy(currentPassword, "Password")} aria-label="Copy password">
                    <CopyIcon className="size-4" />
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setResetOpen(true)}>
            Reset password
          </Button>
        </div>

        <Dialog open={resetOpen} onOpenChange={setResetOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset student password</DialogTitle>
              <DialogDescription>
                Set a new password for this student. Leave blank to generate a temporary password. The student will use it with their Student ID, CNIC, or WhatsApp number.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="new-student-password">New password (optional)</Label>
              <Input
                id="new-student-password"
                value={nextPassword}
                onChange={(e) => setNextPassword(e.target.value)}
                placeholder="Leave blank to auto-generate"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">Minimum 6 characters if you enter one.</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResetOpen(false)} disabled={isPending}>Cancel</Button>
              <Button type="button" onClick={onReset} disabled={isPending}>
                {isPending && <LoaderCircleIcon className="size-4 animate-spin" />}
                Reset password
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

function CredentialRow({ label, value, onCopy }: { label: string; value: string; onCopy?: () => void }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded-md border bg-muted/30 px-2 py-1.5 font-mono text-xs">{value}</code>
        {onCopy && (
          <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" onClick={onCopy} aria-label={`Copy ${label}`}>
            <CopyIcon className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
