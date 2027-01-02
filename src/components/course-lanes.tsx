import { ManualLink as Link } from "@/src/components/manual-link";
import { practiceCount } from "@/src/lib/guide/practice-methods";
import type { CoachingCourse, CoachingCourseKey } from "@/src/lib/manuals/field-navigation";

const courseLabels = {
  beginner: { icon: "🦦", theme: "水なれ" },
  intermediate: { icon: "🐬", theme: "クロール" },
  advanced: { icon: "🐳", theme: "個人メドレー" },
  challenge: { icon: "🐧", theme: "競泳" },
};

export function CourseLanes({ courses, selected }: {
  courses: CoachingCourse[];
  selected?: CoachingCourseKey;
}) {
  return (
    <nav className={selected ? "course-lanes course-lanes--compact" : "course-lanes"} aria-label="コースを選ぶ">
      {courses.map(course => (
        <Link
          href={{ pathname: "/coaching", query: { course: course.key } }}
          key={course.key}
          aria-current={course.key === selected ? "page" : undefined}
        >
          <span className="course-icon" aria-hidden="true">{courseLabels[course.key].icon}</span>
          <span className="course-name">
            <strong>{course.title}</strong>
            <small>{courseLabels[course.key].theme}</small>
          </span>
          {course.key !== "challenge" ? <small className="course-count">練習例{practiceCount(courses, course)}通り</small>
            : course.pages.length > 0 && <small className="course-count">{course.pages.length}種目</small>}
          <span className="course-arrow" aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
}
