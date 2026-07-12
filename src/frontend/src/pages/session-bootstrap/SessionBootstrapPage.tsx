import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "../../components/common/EmptyState";
import { sessionRepository } from "../../repositories/appSessionRepository";

export function SessionBootstrapPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const session = await sessionRepository.createSession();
        if (cancelled) {
          return;
        }

        navigate(`/sessions/${session.sessionId}/workspace`, { replace: true });
      } catch (bootstrapError) {
        if (!cancelled) {
          setError(
            bootstrapError instanceof Error
              ? bootstrapError.message
              : "セッションの作成に失敗しました。",
          );
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  if (error) {
    return (
      <div className="loading-state">
        <EmptyState title="セッション作成に失敗しました" description={error} />
      </div>
    );
  }

  return <div className="loading-state">セッションを作成しています...</div>;
}
