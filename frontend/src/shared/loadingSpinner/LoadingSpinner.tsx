import './LoadingSpinner.css';

export default function LoadingSpinner() {
  return (
    <div className="loading-spinner-container">
      <div className="loading-spinner" />
      <div className="loading-text">Carregando...</div>
    </div>
  );
}
