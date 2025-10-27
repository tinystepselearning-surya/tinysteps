import { Link } from 'react-router-dom';
export default function Courses() {
  return (
    <div className="grid md:grid-cols-3 gap-6">
      <Link to="/main/courses/phonics" className="bg-white rounded-2xl p-6 shadow">Phonics</Link>
      <Link to="/main/courses/grammar" className="bg-white rounded-2xl p-6 shadow">Grammar</Link>
      <Link to="/main/courses/public-speaking" className="bg-white rounded-2xl p-6 shadow">Public Speaking</Link>
    </div>
  );
}
