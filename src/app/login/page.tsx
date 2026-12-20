import { Brand, Carton } from "@/components/Brand";
import { LoginForm } from "@/components/Forms";
const hints: Record<string, string> = {
  role: "This account has no PackProof profile. Contact the workspace owner.",
  service:
    "We could not verify your session. Check your connection and try again.",
  local:
    "Signed out on this device. The remote session could not be confirmed.",
};
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  return (
    <main className="login">
      <section className="poster">
        <Brand />
        <div className="pitch">
          <span className="overline">Packaging review</span>
          <h1>
            Every detail,
            <br />
            <em>before print.</em>
          </h1>
        </div>
        <Carton />
        <div className="posterFoot">
          <span>Artwork &amp; approvals</span>
          <i />
          PackProof
        </div>
      </section>
      <section className="loginPanel">
        <div className="mobileBrand">
          <Brand />
        </div>
        <div className="formWrap">
          <span className="overline">Team workspace</span>
          <h2>Sign in</h2>
          <p>Use the account assigned to your review role.</p>
          <LoginForm
            hint={
              reason && Object.hasOwn(hints, reason) ? hints[reason] : undefined
            }
          />
        </div>
      </section>
    </main>
  );
}
